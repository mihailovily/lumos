import re
from pathlib import Path
from urllib.parse import parse_qs, urlsplit, urlunsplit

import keyring

HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "music.yandex.ru",
    "music.yandex.com",
    "music.yandex.by",
    "music.yandex.kz",
    "music.apple.com",
    "open.spotify.com",
    "spotify.link",
    "spotify.app.link",
}
SECRET_NAMES = {"yandex_token", "apple_token", "spotify_client_id", "spotify_client_secret"}


class UserError(Exception):
    def __init__(self, message: str, code: str = "provider_error", status: int = 400):
        self.message, self.code, self.status = message, code, status
        super().__init__(message)


class Secrets:
    def get(self, name: str) -> str | None:
        if name not in SECRET_NAMES:
            raise UserError("Неизвестный тип подключения.")
        return keyring.get_password("Lumos", name)

    def set(self, name: str, value: str):
        if name not in SECRET_NAMES:
            raise UserError("Неизвестный тип подключения.")
        keyring.set_password("Lumos", name, value.strip())

    def delete(self, name: str):
        if self.get(name):
            keyring.delete_password("Lumos", name)


def validate_url(value: str) -> str:
    if any(c in value for c in "\r\n\x00"):
        raise UserError("Ссылка содержит недопустимые символы.", "invalid_url")
    value = value.strip()
    try:
        u = urlsplit(value)
        if u.scheme != "https" or u.hostname not in HOSTS or u.username or u.password:
            raise ValueError
        if u.port not in (None, 443) or any(c in value for c in "\r\n\x00"):
            raise ValueError
    except ValueError:
        raise UserError("Нужна HTTPS-ссылка YouTube, Яндекс Музыки, Apple Music или Spotify.", "invalid_url")
    # Restrict resource shapes as well as hosts: public services also have redirect endpoints.
    path = u.path.rstrip("/")
    params = parse_qs(u.query)
    host = u.hostname
    valid = False
    if host == "youtu.be":
        valid = bool(re.fullmatch(r"/[a-zA-Z0-9_-]{1,64}", path))
    elif host in {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}:
        valid = (
            (path == "/watch" and bool(re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", params.get("v", [""])[0])))
            or (
                path == "/playlist"
                and bool(re.fullmatch(r"[a-zA-Z0-9_-]{1,200}", params.get("list", [""])[0]))
            )
            or bool(re.fullmatch(r"/(shorts|live|embed)/[a-zA-Z0-9_-]{1,64}", path))
            or host == "music.youtube.com"
            and bool(re.fullmatch(r"/browse/[a-zA-Z0-9_-]{1,100}", path))
        )
    elif host and "yandex" in host:
        valid = bool(
            re.fullmatch(
                r"/(album/[0-9]+(?:/track/[0-9]+)?|track/[0-9]+|users/[^/]+/playlists/[0-9]+|playlists/[a-zA-Z0-9-]+)",
                path,
            )
        )
    elif host == "music.apple.com":
        valid = bool(re.fullmatch(r"/[a-zA-Z]{2}/(album|song|playlist)/(?:[^/]+/)?[a-zA-Z0-9.-]+", path))
    elif host == "open.spotify.com":
        valid = bool(re.fullmatch(r"/(?:intl-[a-zA-Z-]+/)?(track|album|playlist)/[a-zA-Z0-9]+", path))
    elif host in {"spotify.link", "spotify.app.link"}:
        valid = bool(re.fullmatch(r"/[a-zA-Z0-9_-]+", path))
    if not valid:
        raise UserError(
            "Нужна прямая ссылка на трек, альбом или плейлист поддерживаемого сервиса.", "invalid_url"
        )
    # Tracking parameters aren't needed by providers. Keep only media identifiers.
    query = parse_qs(u.query)
    from urllib.parse import urlencode

    safe_query = urlencode({k: v[0] for k, v in query.items() if k in {"v", "list", "i"}})
    return urlunsplit((u.scheme, u.netloc, u.path, safe_query, ""))


def validate_wrapper(value: str) -> str:
    try:
        u = urlsplit(value)
        if (
            u.scheme != "http"
            or u.hostname != "127.0.0.1"
            or u.username
            or u.password
            or u.path not in ("", "/")
            or u.query
            or u.fragment
            or not u.port
        ):
            raise ValueError
    except ValueError:
        raise UserError("Адрес Wrapper должен иметь вид http://127.0.0.1:8080.", "invalid_wrapper")
    return value.rstrip("/")


def safe_name(value: str) -> str:
    value = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", value).strip(" .")[:85]
    if not value or re.fullmatch(r"(?i)(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?", value):
        value = "_" + (value or "Unknown")
    return value


def inside(path: Path, root: Path) -> Path:
    resolved = path.resolve()
    if not resolved.is_relative_to(root.resolve()):
        raise UserError("Путь выходит за пределы папки загрузок.", "invalid_path")
    return resolved


def download_root(value: str) -> Path:
    p = Path(value)
    if not p.is_absolute() or str(p).startswith("\\\\") or p == Path(p.anchor):
        raise UserError("Выбери абсолютный путь к локальной папке, не корень диска.", "invalid_path")
    return p.resolve()


def public_error(error: Exception) -> dict:
    if isinstance(error, UserError):
        return {"message": error.message, "code": error.code}
    name = type(error).__name__.lower()
    status = getattr(getattr(error, "response", None), "status_code", None)
    if "unauthor" in name or "auth" in name or status in (401, 403):
        return {
            "message": "Сервис отклонил авторизацию. Проверь подключение и подписку.",
            "code": "auth_required",
        }
    if "timeout" in name:
        return {"message": "Сервис не ответил вовремя. Попробуй ещё раз.", "code": "timeout"}
    if "connect" in name or "network" in name:
        return {"message": "Не удалось связаться с сервисом. Проверь доступ к нему.", "code": "network"}
    if "downloaderror" in name:
        detail = str(error).lower()
        if any(
            part in detail
            for part in (
                "timed out",
                "timeout",
                "connection reset",
                "remote end closed",
                "content too short",
                "unable to download",
                "incomplete read",
            )
        ):
            return {
                "message": "Не удалось полностью скачать аудио. Проверь соединение и повтори загрузку.",
                "code": "download_interrupted",
            }
        if "http error 403" in detail or "http error 429" in detail:
            return {
                "message": "YouTube временно ограничил доступ к аудио. Повтори позже или выбери другой источник.",
                "code": "rate_limited",
            }
        if "ffmpeg" in detail or "postprocessing" in detail:
            return {
                "message": "Не удалось обработать аудио или обложку. Проверь FFmpeg в настройках.",
                "code": "postprocessing_failed",
            }
        if "unavailable" in detail or "private video" in detail or "removed" in detail:
            return {
                "message": "Видео недоступно, удалено или закрыто. Проверь исходную ссылку.",
                "code": "unavailable",
            }
        if "sign in" in detail or "bot" in detail or "cookies" in detail:
            return {
                "message": "YouTube требует подтверждения входа или ограничил запрос. Попробуй позже или выбери другой источник.",
                "code": "auth_required",
            }
    # Raw provider exceptions can contain signed URLs, cookies and tokens.
    return {
        "message": "Сервис не смог выполнить запрос. Проверь подключение или повтори позже.",
        "code": "provider_error",
    }
