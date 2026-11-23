import asyncio
import contextlib
import importlib.metadata
import json
import os
import shutil
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .jobs import JobRunner
from .matching import match
from .models import (
    AppleChallenge,
    AppleLogin,
    BatchRequest,
    CollectionSummary,
    CredentialRequest,
    FileDeleteRequest,
    ResolveRequest,
    Settings,
)
from .providers import providers
from .providers.base import deno, ffmpeg
from .security import Secrets, UserError, download_root, public_error, validate_url, validate_wrapper
from .store import Store

PROJECT = Path(__file__).resolve().parents[2]


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    kind: str = Field(default="track", pattern="^(track|album|playlist)$")
    sources: list[str] = Field(
        default_factory=lambda: ["youtube", "yandex", "apple"], min_length=1, max_length=3
    )
    reference_id: str | None = None


class Events:
    def __init__(self):
        self.listeners = set()

    def publish(self, event, data):
        for queue in tuple(self.listeners):
            if queue.full():
                with contextlib.suppress(asyncio.QueueEmpty):
                    queue.get_nowait()
            queue.put_nowait((event, data))


def create_app(data_root: Path | None = None, secrets=None):
    root = data_root or Path(os.environ.get("LUMOS_DATA_DIR", PROJECT / ".local"))
    store = Store(root)
    if not store._settings():
        store.save_settings(Settings(download_dir=str(store.root / "downloads")))
    for job in store.jobs():
        if job["status"] in ("running", "queued"):
            store.update(job["id"], status="interrupted", stage="Прервано при перезапуске")
    secrets = secrets or Secrets()
    events = Events()
    runner = JobRunner(store, events.publish)
    catalog, probes, searches, tasks = {}, {}, {}, set()

    def remember(items):
        if len(catalog) + len(items) > 20000:
            raise UserError(
                "Слишком много результатов. Перезапусти приложение перед следующим большим поиском."
            )
        for item in items:
            validate_url(item.url)
            item.id = uuid.uuid4().hex
            catalog[item.id] = item
        return [i.model_dump(mode="json") for i in items]

    def item_for(iid):
        if iid not in catalog:
            raise UserError("Результат устарел. Выполни поиск заново.", "not_found", 404)
        return catalog[iid]

    def track_task(coroutine):
        task = asyncio.create_task(coroutine)
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        return task

    @asynccontextmanager
    async def lifespan(_):
        await runner.start()
        yield
        for task in tuple(tasks):
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await runner.close()

    app = FastAPI(title="Lumos", version="0.1.0", lifespan=lifespan)
    app.state.store, app.state.runner = store, runner
    app.state.catalog, app.state.probes = catalog, probes

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        host = request.headers.get("host", "").lower()
        hostname = host.split(":")[0]
        if hostname not in {"127.0.0.1", "localhost"}:
            return JSONResponse({"message": "Доступ разрешён только с этого компьютера."}, status_code=403)
        origin = request.headers.get("origin")
        if origin:
            u = urlsplit(origin)
            valid_origin = u.scheme == "http" and u.netloc == host
            if not valid_origin:
                return JSONResponse({"message": "Запрос с другого сайта отклонён."}, status_code=403)
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            if request.headers.get("x-lumos-client") != "web":
                return JSONResponse({"message": "Запрос должен быть отправлен из Lumos."}, status_code=403)
        try:
            response = await call_next(request)
        except Exception as error:
            info = public_error(error)
            return JSONResponse(info, status_code=getattr(error, "status", 502))
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'self'"
        )
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(UserError)
    async def user_error(_, exc):
        return JSONResponse(public_error(exc), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_, exc):
        fields = [".".join(str(x) for x in e["loc"]) for e in exc.errors()]
        return JSONResponse(
            {"message": "Проверь заполнение полей: " + ", ".join(fields), "code": "validation"},
            status_code=422,
        )

    @app.get("/api/v1/health")
    async def health():
        return {"app": "lumos", "version": "0.1.0"}

    @app.get("/api/v1/settings")
    async def settings_get():
        return store.settings()

    @app.put("/api/v1/settings")
    async def settings_put(settings: Settings):
        settings.download_dir = str(download_root(settings.download_dir))
        settings.wrapper_url = validate_wrapper(settings.wrapper_url)
        for path in (settings.ffmpeg_path, settings.deno_path):
            if path and (not Path(path).is_absolute() or not Path(path).is_file()):
                raise UserError("Путь к инструменту должен указывать на существующий локальный файл.")
        store.save_settings(settings)
        return settings

    async def source_status(source, provider):
        try:
            async with asyncio.timeout(18):
                result = await provider.status()
        except Exception as error:
            result = {"source": source, "state": "error", **public_error(error)}
        verified = any(j["status"] == "complete" and j["item"]["source"] == source for j in store.jobs())
        result["download_verified"] = verified
        return result

    @app.get("/api/v1/connections")
    async def connections():
        p = providers(secrets, store.settings())
        return await asyncio.gather(*(source_status(s, provider) for s, provider in p.items()))

    @app.put("/api/v1/connections/{name}")
    async def credential_put(name: str, body: CredentialRequest):
        await asyncio.to_thread(secrets.set, name, body.value)
        return {"saved": True}

    @app.delete("/api/v1/connections/{name}")
    async def credential_delete(name: str):
        await asyncio.to_thread(secrets.delete, name)
        return {"deleted": True}

    @app.post("/api/v1/apple/login")
    async def apple_login(body: AppleLogin):
        apple = providers(secrets, store.settings())["apple"]
        return await apple.wrapper_request("POST", "/session/login", body.model_dump())

    @app.post("/api/v1/apple/challenge")
    async def apple_challenge(body: AppleChallenge):
        apple = providers(secrets, store.settings())["apple"]
        return await apple.wrapper_request("POST", "/session/challenge", body.model_dump())

    @app.get("/api/v1/diagnostics")
    async def diagnostics():
        settings = store.settings()
        packages = {}
        for name in ("yt-dlp", "gamdl", "yandex-music-downloader", "fastapi"):
            try:
                packages[name] = importlib.metadata.version(name)
            except importlib.metadata.PackageNotFoundError:
                packages[name] = None
        try:
            ff = ffmpeg(settings)
        except Exception:
            ff = None
        return {
            "packages": packages,
            "ffmpeg": ff,
            "deno": deno(settings),
            "docker": shutil.which("docker"),
            "wrapper_required": "1.0.0",
            "data_dir": str(store.root),
        }

    @app.post("/api/v1/resolve")
    async def resolve(body: ResolveRequest):
        url = validate_url(body.url)
        # Short Spotify links are resolved one hop at a time; never follow arbitrary redirects.
        async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
            for _ in range(5):
                if urlsplit(url).hostname not in {"spotify.link", "spotify.app.link"}:
                    break
                response = await client.get(url)
                if response.is_redirect:
                    url = validate_url(response.headers["location"])
                else:
                    break
        host = urlsplit(url).hostname
        source = (
            "spotify"
            if "spotify" in host
            else "apple"
            if host == "music.apple.com"
            else "yandex"
            if "yandex" in host
            else "youtube"
        )
        provider = providers(secrets, store.settings())[source]
        async with asyncio.timeout(100):
            title, items = await provider.resolve(url)
        collection = getattr(provider, "collection", None)
        if collection is None:
            kind = (
                "playlist"
                if "playlist" in url
                else "album"
                if "/album/" in url and "/track/" not in url and "?i=" not in url
                else "track"
            )
            first = items[0] if items else None
            collection = CollectionSummary(
                kind=kind,
                title=title,
                artist=first.artist if first and kind != "playlist" else "",
                artwork=first.artwork if first and kind != "playlist" else "",
            )
        collection.track_count = len(items)
        collection.duration = sum(item.duration for item in items)
        return {"title": title, "source": source, "items": remember(items), "collection": collection}

    async def search_source(sid, source, provider, body):
        try:
            async with asyncio.timeout(45):
                items = await provider.search(body.query.strip(), body.kind)
            if body.reference_id:
                reference = item_for(body.reference_id)
                for item in items:
                    item.match_score, item.match_note = match(reference, item)
                items.sort(key=lambda i: i.match_score or 0, reverse=True)
            searches[sid]["sources"][source] = {"state": "complete", "items": remember(items)}
        except Exception as error:
            searches[sid]["sources"][source] = {"state": "error", "items": [], **public_error(error)}
        events.publish("search", {"id": sid})

    @app.post("/api/v1/search", status_code=202)
    async def search(body: SearchRequest):
        p = providers(secrets, store.settings())
        if any(s not in {"youtube", "yandex", "apple"} for s in body.sources):
            raise UserError("Неизвестный источник поиска.")
        if body.reference_id:
            item_for(body.reference_id)
        if len(searches) >= 100:
            oldest = next(iter(searches))
            if all(s["state"] != "loading" for s in searches[oldest]["sources"].values()):
                searches.pop(oldest)
        sid = uuid.uuid4().hex
        searches[sid] = {
            "id": sid,
            "query": body.query,
            "sources": {s: {"state": "loading", "items": []} for s in body.sources},
        }
        for source in dict.fromkeys(body.sources):
            track_task(search_source(sid, source, p[source], body))
        return searches[sid]

    @app.get("/api/v1/search/{sid}")
    async def search_get(sid: str):
        if sid not in searches:
            raise UserError("Поиск устарел. Повтори запрос.", "not_found", 404)
        return searches[sid]

    @app.post("/api/v1/items/{iid}/formats")
    async def formats(iid: str):
        item = item_for(iid)
        if item.kind != "track":
            raise UserError("Сначала открой альбом или плейлист.")
        async with asyncio.timeout(90):
            choices = await providers(secrets, store.settings())[item.source].formats(item)
        probes[iid] = {f.id: f for f in choices}
        return choices

    @app.get("/api/v1/jobs")
    async def jobs():
        return store.jobs()

    @app.post("/api/v1/jobs", status_code=202)
    async def enqueue(body: BatchRequest):
        checked = []
        for selection in body.items:
            item = item_for(selection.item_id)
            fmt = probes.get(item.id, {}).get(selection.format_id)
            if fmt is None:
                raise UserError("Проверь доступное качество перед скачиванием.", "probe_required")
            checked.append((item, fmt))
        jobs = []
        for item, fmt in checked:
            job = store.create_job(item, fmt.model_dump())
            await runner.enqueue(job)
            jobs.append(job)
        return jobs

    @app.post("/api/v1/jobs/clear-history")
    async def clear_history():
        store.hide_history()
        events.publish("jobs", {})
        return {"ok": True}

    @app.post("/api/v1/jobs/cancel-all")
    async def cancel_all():
        return {"results": await runner.cancel_all()}

    @app.delete("/api/v1/jobs/{jid}/history")
    async def hide_history(jid: str):
        job = store.job(jid)
        if not job:
            raise UserError("Загрузка не найдена.", "not_found", 404)
        if job["status"] in ("queued", "running"):
            raise UserError("Сначала отмени загрузку.", "active_job", 409)
        store.hide_history(jid)
        events.publish("jobs", {})
        return {"ok": True}

    @app.post("/api/v1/files/delete-all")
    async def delete_all_files(body: FileDeleteRequest):
        ids = list(dict.fromkeys(body.ids))
        return {"results": runner.delete_files(ids)}

    @app.delete("/api/v1/files/{jid}")
    async def delete_file(jid: str):
        return {"results": runner.delete_files([jid])}

    @app.post("/api/v1/jobs/{jid}/cancel")
    async def cancel(jid: str):
        await runner.cancel(jid)
        return {"ok": True}

    @app.post("/api/v1/jobs/{jid}/retry")
    async def retry(jid: str):
        await runner.retry(jid)
        return {"ok": True}

    @app.get("/api/v1/files")
    async def files():
        return [j for j in store.jobs() if j["status"] == "complete"]

    @app.get("/api/v1/files/{jid}")
    async def file_get(jid: str):
        job = store.job(jid)
        if not job or job["status"] != "complete" or not Path(job["path"]).is_file():
            raise UserError("Файл не найден. Возможно, он был перемещён.", "not_found", 404)
        return FileResponse(job["path"], filename=Path(job["path"]).name)

    @app.post("/api/v1/files/{jid}/reveal")
    async def reveal(jid: str):
        job = store.job(jid)
        if not job or job["status"] != "complete" or not Path(job["path"]).is_file():
            raise UserError("Готовый файл не найден.", "not_found", 404)
        if os.name == "nt":
            os.startfile(str(Path(job["path"]).parent))
        return {"ok": True}

    @app.get("/api/v1/events")
    async def stream(request: Request):
        async def generate():
            queue = asyncio.Queue(maxsize=64)
            events.listeners.add(queue)
            try:
                yield "event: ready\ndata: {}\n\n"
                while not await request.is_disconnected():
                    try:
                        event, data = await asyncio.wait_for(queue.get(), 15)
                        yield f"event: {event}\ndata: {json.dumps(data)}\n\n"
                    except TimeoutError:
                        yield ": ping\n\n"
            finally:
                events.listeners.discard(queue)

        return StreamingResponse(
            generate(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
        )

    dist = PROJECT / "frontend" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="ui")
    else:

        @app.get("/")
        async def missing_ui():
            return JSONResponse(
                {"message": "Собери интерфейс: npm ci --prefix frontend && npm run build --prefix frontend"},
                status_code=503,
            )

    return app
