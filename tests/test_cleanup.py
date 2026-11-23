import asyncio
from pathlib import Path

from fastapi.testclient import TestClient

from lumos.app import create_app
from lumos.jobs import JobRunner
from lumos.store import Store


def completed(store, item, fmt, path):
    job = store.create_job(item, fmt.model_dump())
    store.update(job["id"], status="complete", path=str(path))
    return job["id"]


def test_history_migration_and_duplicate_keep_library(tmp_path, item, fmt):
    store = Store(tmp_path)
    path = tmp_path / "music.m4a"
    path.write_bytes(b"audio")
    jid = completed(store, item, fmt, path)
    with store.connect() as db:
        db.execute("ALTER TABLE jobs DROP COLUMN history_hidden")
    store = Store(tmp_path)
    assert store.job(jid)["history_hidden"] == 0
    store.hide_history()
    store = Store(tmp_path)
    assert store.job(jid)["history_hidden"] == 1
    assert path.read_bytes() == b"audio"
    assert store.create_job(item, fmt.model_dump())["id"] == jid


def test_cleanup_api_preserves_library_and_active_jobs(tmp_path, secrets, item, fmt, monkeypatch):
    app = create_app(tmp_path, secrets)
    store = app.state.store
    path = tmp_path / "music.m4a"
    path.write_bytes(b"audio")
    jid = completed(store, item, fmt, path)
    queued = store.create_job(item.model_copy(update={"source_id": "other"}), fmt.model_dump())

    async def hold():
        await asyncio.Event().wait()

    monkeypatch.setattr(app.state.runner, "loop", hold)
    with TestClient(app, base_url="http://127.0.0.1", headers={"X-Lumos-Client": "web"}) as client:
        assert client.delete(f"/api/v1/jobs/{queued['id']}/history").status_code == 409
        assert client.post("/api/v1/jobs/clear-history").status_code == 200
        jobs = {j["id"]: j for j in client.get("/api/v1/jobs").json()}
        assert jobs[jid]["history_hidden"] and not jobs[queued["id"]]["history_hidden"]
        assert len(client.get("/api/v1/files").json()) == 1
        assert client.get(f"/api/v1/files/{jid}").content == b"audio"
        assert client.post("/api/v1/jobs/cancel-all").json()["results"][0]["ok"]
        assert store.job(queued["id"])["status"] == "cancelled"
        assert client.delete(f"/api/v1/jobs/{queued['id']}/history").status_code == 200
        result = client.post("/api/v1/files/delete-all", json={"ids": [jid]}).json()["results"]
        assert result == [{"id": jid, "ok": True}]
        assert not path.exists() and store.job(jid) is None
        assert client.get("/api/v1/files").json() == []


def test_file_deletion_partial_failure_and_missing_file(tmp_path, item, fmt, monkeypatch):
    store = Store(tmp_path)
    runner = JobRunner(store, lambda *_: None)
    paths = [tmp_path / name for name in ("ok.m4a", "busy.m4a", "missing.m4a")]
    paths[0].write_bytes(b"ok")
    paths[1].write_bytes(b"busy")
    ids = [
        completed(store, item.model_copy(update={"source_id": str(i)}), fmt, path)
        for i, path in enumerate(paths)
    ]
    unlink = Path.unlink

    def deny_busy(path, *args, **kwargs):
        if path == paths[1]:
            raise PermissionError("private system error")
        return unlink(path, *args, **kwargs)

    monkeypatch.setattr(Path, "unlink", deny_busy)
    results = runner.delete_files(ids)
    assert [entry["ok"] for entry in results] == [True, False, True]
    assert "private" not in results[1]["message"]
    assert store.job(ids[1]) and paths[1].is_file()
    assert store.job(ids[0]) is None and store.job(ids[2]) is None


def test_deletion_rejects_directory_and_link(tmp_path, item, fmt, monkeypatch):
    store = Store(tmp_path)
    runner = JobRunner(store, lambda *_: None)
    directory = tmp_path / "folder"
    directory.mkdir()
    child = directory / "track.m4a"
    child.write_bytes(b"keep")
    jid = completed(store, item, fmt, directory)
    assert not runner.delete_files([jid])[0]["ok"]
    store.update(jid, path=str(child))
    original = Path.is_symlink
    monkeypatch.setattr(Path, "is_symlink", lambda path: path == directory or original(path))
    assert not runner.delete_files([jid])[0]["ok"]
    assert child.read_bytes() == b"keep"


def test_bulk_cancel_stops_running_worker(tmp_path, item, fmt, monkeypatch):
    from unittest.mock import AsyncMock

    from lumos import jobs

    store = Store(tmp_path)
    job = store.create_job(item, fmt.model_dump())
    store.update(job["id"], status="running")
    runner = JobRunner(store, lambda *_: None)
    process = object()
    runner.active[job["id"]] = process
    stop = AsyncMock()
    monkeypatch.setattr(jobs, "stop_process", stop)
    asyncio.run(runner.cancel_all())
    stop.assert_awaited_once_with(process)
    assert store.job(job["id"])["status"] == "cancelled"


def test_youtube_errors_never_expose_media_urls():
    from yt_dlp.utils import DownloadError

    from lumos.security import public_error

    for detail, code in [
        ("Unable to download: https://secret.invalid/?token=private", "download_interrupted"),
        ("HTTP Error 403: https://secret.invalid/?token=private", "rate_limited"),
        ("Postprocessing ffmpeg failed: https://secret.invalid/?token=private", "postprocessing_failed"),
    ]:
        result = public_error(DownloadError(detail))
        assert result["code"] == code
        assert "private" not in str(result) and "https" not in str(result)


def test_delete_only_confirmed_ids_and_single_file(tmp_path, secrets, item, fmt):
    app = create_app(tmp_path, secrets)
    store = app.state.store
    first = tmp_path / "first.m4a"
    second = tmp_path / "second.m4a"
    first.write_bytes(b"first")
    second.write_bytes(b"second")
    one = completed(store, item, fmt, first)
    two = completed(store, item.model_copy(update={"source_id": "second"}), fmt, second)
    with TestClient(app, base_url="http://127.0.0.1", headers={"X-Lumos-Client": "web"}) as client:
        assert client.post("/api/v1/files/delete-all").status_code == 422
        assert client.post("/api/v1/files/delete-all", json={"ids": [one]}).json()["results"][0]["ok"]
        assert not first.exists() and second.exists()
        assert len(client.get("/api/v1/files").json()) == 1
        assert client.delete(f"/api/v1/files/{two}").json()["results"][0]["ok"]
        assert not second.exists()
