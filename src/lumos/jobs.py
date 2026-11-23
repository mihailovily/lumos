import asyncio
import contextlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from .security import UserError, download_root, inside, safe_name


async def stop_process(process):
    if process.returncode is not None:
        return
    if os.name == "nt":
        killer = await asyncio.create_subprocess_exec(
            "taskkill",
            "/PID",
            str(process.pid),
            "/T",
            "/F",
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        await killer.wait()
    else:
        import signal

        os.killpg(process.pid, signal.SIGKILL)
    with contextlib.suppress(ProcessLookupError):
        process.kill()
    await process.wait()


def publish_file(source: Path, target: Path):
    """Publish only a complete file, and never replace an existing destination."""
    import uuid

    temporary = target.with_name(".lumos-" + uuid.uuid4().hex + ".part")
    created = False
    try:
        with temporary.open("xb") as output:
            created = True
            with source.open("rb") as input_file:
                shutil.copyfileobj(input_file, output)
        if os.name == "nt":
            # Windows rename fails if the destination exists (unlike os.replace).
            temporary.rename(target)
        else:
            os.link(temporary, target)
    finally:
        if created:
            temporary.unlink(missing_ok=True)


class JobRunner:
    def __init__(self, store, publish):
        self.store, self.publish = store, publish
        self.pending = asyncio.Queue()
        self.active = {}
        self.task = None

    async def start(self):
        self.task = asyncio.create_task(self.loop())

    async def close(self):
        if self.task:
            self.task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.task

    async def enqueue(self, job):
        if job["status"] == "queued":
            await self.pending.put(job["id"])
        self.publish("jobs", {})

    async def cancel(self, jid):
        job = self.store.job(jid)
        if not job:
            raise UserError("Загрузка не найдена.", "not_found", 404)
        if job["status"] not in ("queued", "running"):
            return
        self.store.update(jid, status="cancelled", stage="Отменено")
        if process := self.active.get(jid):
            await stop_process(process)
        self.publish("jobs", {})

    async def retry(self, jid):
        job = self.store.job(jid)
        if not job or job["status"] not in ("failed", "cancelled", "interrupted"):
            raise UserError("Эту загрузку нельзя повторить.")
        self.store.update(
            jid, status="queued", progress=0, error="", error_code="", stage="В очереди", history_hidden=0
        )
        await self.enqueue(self.store.job(jid))

    async def cancel_all(self):
        results = []
        for job in self.store.jobs():
            if job["status"] in ("running", "queued"):
                await self.cancel(job["id"])
                results.append({"id": job["id"], "ok": True})
        return results

    def delete_files(self, ids):
        # Only database-owned paths are accepted. Never traverse a link or directory.
        results = []
        for jid in ids:
            try:
                job = self.store.job(jid)
                if not job or job["status"] != "complete" or not job["path"]:
                    raise UserError("Готовый файл не найден.", "not_found", 404)
                path = Path(job["path"])
                if not path.is_absolute() or any(
                    p.is_symlink() or (hasattr(p, "is_junction") and p.is_junction())
                    for p in (path, *path.parents)
                ):
                    raise UserError("Удаление файлов по ссылкам запрещено.", "invalid_path")
                if path.exists():
                    if not path.is_file():
                        raise UserError("Зарегистрированный путь не является файлом.", "invalid_path")
                    path.unlink()
                self.store.delete_job(jid)
                results.append({"id": jid, "ok": True})
            except (OSError, UserError) as error:
                message = (
                    error.message
                    if isinstance(error, UserError)
                    else "Не удалось удалить файл. Возможно, он занят или нет доступа."
                )
                results.append({"id": jid, "ok": False, "message": message})
        self.publish("jobs", {})
        return results

    async def loop(self):
        while True:
            jid = await self.pending.get()
            try:
                if self.store.job(jid)["status"] == "queued":
                    await self.run(jid)
            finally:
                self.pending.task_done()

    async def run(self, jid):
        job, settings = self.store.job(jid), self.store.settings()
        stage = inside(self.store.root / "staging" / jid, self.store.root)
        process = None
        try:
            self.store.update(jid, status="running", stage="Подготовка")
            self.publish("jobs", {})
            flags = (
                {"creationflags": subprocess.CREATE_NO_WINDOW}
                if os.name == "nt"
                else {"start_new_session": True}
            )
            process = await asyncio.create_subprocess_exec(
                sys.executable,
                "-m",
                "lumos.worker",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
                limit=128 * 1024,
                **flags,
            )
            self.active[jid] = process
            if self.store.job(jid)["status"] == "cancelled":
                await stop_process(process)
                return
            payload = {
                "item": job["item"],
                "format": job["format"],
                "settings": settings.model_dump(),
                "stage": str(stage),
            }
            process.stdin.write((json.dumps(payload) + "\n").encode())
            await process.stdin.drain()
            process.stdin.close()
            result, error, error_code, error_stage = None, "", "", ""
            async with asyncio.timeout(1800):
                while line := await process.stdout.readline():
                    if self.store.job(jid)["status"] != "running":
                        continue
                    try:
                        event = json.loads(line)
                    except (ValueError, UnicodeDecodeError):
                        continue
                    if "error" in event:
                        error = event["error"]["message"]
                        error_code = event["error"].get("code", "provider_error")
                        error_stage = event.get("error_stage", "")
                    if "result" in event:
                        result = event["result"]
                    if "progress" in event:
                        self.store.update(
                            jid,
                            progress=max(0, min(99, float(event["progress"]))),
                            stage=event.get("stage", "Скачивание"),
                        )
                        self.publish("jobs", {})
                await process.wait()
            if self.store.job(jid)["status"] == "cancelled":
                return
            if process.returncode or not result:
                raise UserError(
                    (error_stage + ": " if error_stage else "") + error
                    if error
                    else "Загрузчик завершился без готового файла. Проверь подключение и компоненты.",
                    error_code or "worker_failed",
                )
            staged = inside(Path(result["staged_path"]), stage)
            root = download_root(settings.download_dir)
            item, fmt = job["item"], job["format"]
            folder = inside(
                root
                / safe_name(item["artist"] or "Unknown Artist")[:55]
                / safe_name(item["album"] or "Singles")[:55],
                root,
            )
            folder.mkdir(parents=True, exist_ok=True)
            prefix = f"{item['disc_number']:02d}-{item['track_number']:02d} " if item["track_number"] else ""
            name = prefix + safe_name(item["title"])[:65] + f" [{item['source']}-{safe_name(fmt['id'])}]"
            target = inside(folder / (name + staged.suffix), root)
            if target.exists():
                target = target.with_stem(target.stem + " " + jid[:8])
            publish_file(staged, target)
            self.store.update(
                jid,
                status="complete",
                progress=100,
                stage="Готово",
                path=str(target),
                actual=result["actual"],
            )
        except asyncio.CancelledError:
            if process:
                await stop_process(process)
            if self.store.job(jid)["status"] == "running":
                self.store.update(jid, status="interrupted", stage="Прервано при закрытии")
            raise
        except Exception as error:
            if process:
                await stop_process(process)
            if self.store.job(jid)["status"] != "cancelled":
                from .security import public_error

                self.store.update(
                    jid,
                    status="failed",
                    error=public_error(error)["message"],
                    error_code=public_error(error)["code"],
                    stage="Ошибка",
                )
        finally:
            self.active.pop(jid, None)
            if stage.exists():
                with contextlib.suppress(OSError):
                    shutil.rmtree(inside(stage, self.store.root))
            self.publish("jobs", {})
