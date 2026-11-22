import asyncio
import sys
import time

from fastapi.testclient import TestClient

from lumos.app import create_app
from lumos.jobs import JobRunner
from lumos.security import UserError
from lumos.store import Store

HEADERS = {"X-Lumos-Client": "web"}


class FakeProvider:
    def __init__(self, item, fmt, fail=False):
        self.item, self.fmt, self.fail = item, fmt, fail

    async def search(self, *_):
        if self.fail:
            raise UserError("Нужна авторизация", "auth_required")
        return [self.item.model_copy()]

    async def resolve(self, *_):
        return "Album", [
            self.item.model_copy(update={"track_number": 1}),
            self.item.model_copy(update={"source_id": "second", "track_number": 2}),
        ]

    async def formats(self, *_):
        return [self.fmt]


def test_search_partial_failure_and_manual_queue(tmp_path, secrets, item, fmt, monkeypatch):
    from lumos import app as app_module

    mapping = {"youtube": FakeProvider(item, fmt), "yandex": FakeProvider(item, fmt, True)}
    monkeypatch.setattr(app_module, "providers", lambda *_: mapping)
    app = create_app(tmp_path, secrets)

    async def hold():
        await asyncio.Event().wait()

    monkeypatch.setattr(app.state.runner, "loop", hold)
    with TestClient(app, base_url="http://127.0.0.1", headers=HEADERS) as client:
        search = client.post(
            "/api/v1/search", json={"query": "music", "sources": ["youtube", "yandex"]}
        ).json()
        for _ in range(50):
            response = client.get("/api/v1/search/" + search["id"]).json()
            if all(s["state"] != "loading" for s in response["sources"].values()):
                break
            time.sleep(0.01)
        assert response["sources"]["yandex"]["code"] == "auth_required"
        found = response["sources"]["youtube"]["items"][0]
        assert client.get("/api/v1/jobs").json() == []
        selection = {"items": [{"item_id": found["id"], "format_id": fmt.id}]}
        assert client.post("/api/v1/jobs", json=selection).status_code == 400
        assert client.post("/api/v1/items/" + found["id"] + "/formats").json()[0]["id"] == fmt.id
        job = client.post("/api/v1/jobs", json=selection).json()[0]
        duplicate = client.post("/api/v1/jobs", json=selection).json()[0]
        assert duplicate["id"] == job["id"]
        assert len(client.get("/api/v1/jobs").json()) == 1
        assert client.post("/api/v1/jobs/" + job["id"] + "/cancel").status_code == 200
        assert client.get("/api/v1/jobs").json()[0]["status"] == "cancelled"
        assert client.post("/api/v1/jobs/" + job["id"] + "/retry").status_code == 200
        assert client.get("/api/v1/jobs").json()[0]["status"] == "queued"


def test_album_expansion_and_batch_validation(tmp_path, secrets, item, fmt, monkeypatch):
    from lumos import app as app_module

    monkeypatch.setattr(app_module, "providers", lambda *_: {"youtube": FakeProvider(item, fmt)})
    app = create_app(tmp_path, secrets)
    with TestClient(app, base_url="http://127.0.0.1", headers=HEADERS) as client:
        data = client.post("/api/v1/resolve", json={"url": item.url}).json()
        assert [t["track_number"] for t in data["items"]] == [1, 2]
        first = data["items"][0]
        client.post("/api/v1/items/" + first["id"] + "/formats")
        result = client.post(
            "/api/v1/jobs",
            json={
                "items": [
                    {"item_id": first["id"], "format_id": fmt.id},
                    {"item_id": "missing", "format_id": fmt.id},
                ]
            },
        )
        assert result.status_code == 404
        assert client.get("/api/v1/jobs").json() == []


def test_restart_marks_unfinished_and_preserves_complete(tmp_path, secrets, item, fmt):
    store = Store(tmp_path)
    job = store.create_job(item, fmt.model_dump())
    store.update(job["id"], status="running", progress=42)
    app = create_app(tmp_path, secrets)
    assert app.state.store.job(job["id"])["status"] == "interrupted"
    assert app.state.store.job(job["id"])["progress"] == 42


async def test_running_cancel_kills_process_tree(tmp_path, item, fmt):
    store = Store(tmp_path)
    job = store.create_job(item, fmt.model_dump())
    store.update(job["id"], status="running")
    runner = JobRunner(store, lambda *_: None)
    import os
    import subprocess

    flags = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {"start_new_session": True}
    process = await asyncio.create_subprocess_exec(
        sys.executable, "-c", "import time; time.sleep(120)", **flags
    )
    runner.active[job["id"]] = process
    await runner.cancel(job["id"])
    assert process.returncode is not None
    assert store.job(job["id"])["status"] == "cancelled"


def test_missing_file_and_spoofed_requests(tmp_path, secrets):
    with TestClient(create_app(tmp_path, secrets), base_url="http://127.0.0.1", headers=HEADERS) as client:
        assert client.get("/api/v1/files/unknown").status_code == 404
        assert client.post("/api/v1/files/unknown/reveal").status_code == 404
        assert client.post("/api/v1/search", json={"query": "a", "sources": ["spotify"]}).status_code == 400


def test_publication_never_deletes_existing_target(tmp_path):
    from lumos.jobs import publish_file

    source = tmp_path / "source.m4a"
    target = tmp_path / "existing.m4a"
    source.write_bytes(b"new recording")
    target.write_bytes(b"original recording")
    import pytest

    with pytest.raises(FileExistsError):
        publish_file(source, target)
    assert target.read_bytes() == b"original recording"
    assert not list(tmp_path.glob("*.part"))


def test_publication_creates_complete_file(tmp_path):
    from lumos.jobs import publish_file

    source = tmp_path / "source.m4a"
    target = tmp_path / "new.m4a"
    source.write_bytes(b"complete recording")
    publish_file(source, target)
    assert target.read_bytes() == source.read_bytes()
    assert not list(tmp_path.glob("*.part"))


def test_resolve_exposes_collection_cover_without_replacing_track_cover(
    tmp_path, secrets, item, fmt, monkeypatch
):
    from lumos import app as app_module
    from lumos.models import CollectionSummary

    provider = FakeProvider(item, fmt)
    provider.collection = CollectionSummary(
        kind="playlist",
        title="Collection",
        artist="Owner",
        artwork="https://example.test/playlist.jpg",
        description="Description",
        year="2026",
    )
    monkeypatch.setattr(app_module, "providers", lambda *_: {"youtube": provider})
    with TestClient(create_app(tmp_path, secrets), base_url="http://127.0.0.1", headers=HEADERS) as client:
        data = client.post("/api/v1/resolve", json={"url": item.url}).json()
        assert data["title"] == "Album"
        assert data["source"] == "youtube"
        assert len(data["items"]) == 2
        assert data["collection"]["artwork"] == "https://example.test/playlist.jpg"
        assert data["collection"]["artist"] == "Owner"
        assert data["collection"]["track_count"] == 2
        assert data["items"][0]["artwork"] == item.artwork
