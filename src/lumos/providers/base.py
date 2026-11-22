import asyncio
import shutil
from pathlib import Path

from ..models import MediaItem
from ..security import UserError


class Provider:
    source = ""

    def __init__(self, secrets, settings):
        self.secrets, self.settings = secrets, settings

    async def search(self, query: str, kind: str) -> list[MediaItem]:
        return []

    async def resolve(self, url: str) -> tuple[str, list[MediaItem]]:
        raise UserError("Этот тип ссылки пока не поддерживается.")

    async def formats(self, item: MediaItem):
        raise UserError("Сервис не является источником аудио.")

    async def status(self):
        return {"source": self.source, "state": "unverified", "message": "Требуется проверка"}


def ffmpeg(settings) -> str:
    configured = settings.ffmpeg_path
    if configured:
        if not Path(configured).is_file():
            raise UserError("Указанный FFmpeg не найден. Проверь настройки.", "missing_component")
        return configured
    if found := shutil.which("ffmpeg"):
        return found
    import imageio_ffmpeg

    return imageio_ffmpeg.get_ffmpeg_exe()


async def bounded_thread(function, *args, timeout=40):
    return await asyncio.wait_for(asyncio.to_thread(function, *args), timeout)


def deno(settings) -> str | None:
    if settings.deno_path:
        return settings.deno_path
    bundled = Path(__file__).resolve().parents[3] / ".local" / "tools" / "deno.exe"
    return str(bundled) if bundled.is_file() else shutil.which("deno")
