from urllib.parse import quote_plus

from yt_dlp import YoutubeDL

from ..models import AudioFormat, MediaItem, Source
from ..security import UserError, validate_url
from .base import Provider, bounded_thread, collection_summary, deno


def options(settings):
    opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "socket_timeout": 15,
        "retries": 3,
        "fragment_retries": 3,
        "extractor_retries": 1,
        "noplaylist": True,
        "logger": QuietLogger(),
    }
    if runtime := deno(settings):
        opts["js_runtimes"] = {"deno": {"path": runtime}}
    return opts


class QuietLogger:
    def debug(self, _):
        pass

    def warning(self, _):
        pass

    def error(self, _):
        pass


def youtube_item(data, kind="track"):
    vid = data.get("id") or ""
    is_list = (
        kind != "track" or data.get("_type") in ("playlist", "url") and data.get("ie_key") == "YoutubeTab"
    )
    url = data.get("webpage_url") or data.get("url") or ""
    if not url.startswith("https://"):
        url = (
            f"https://www.youtube.com/watch?v={vid}"
            if not is_list
            else f"https://www.youtube.com/playlist?list={vid}"
        )
    validate_url(url)
    return MediaItem(
        source=Source.YOUTUBE,
        source_id=vid,
        url=url,
        kind=kind,
        title=data.get("track") or data.get("title") or "Без названия",
        artist=data.get("artist") or data.get("uploader") or data.get("channel") or "",
        album=data.get("album") or "",
        duration=data.get("duration") or 0,
        artwork=data.get("thumbnail")
        or next((t["url"] for t in reversed(data.get("thumbnails") or []) if t.get("url")), "")
        or (f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if not is_list else ""),
    )


def audio_formats(info):
    result = []
    for fmt in info.get("formats", []):
        if fmt.get("vcodec") != "none" or fmt.get("acodec") in (None, "none") or fmt.get("has_drm"):
            continue
        codec = fmt["acodec"]
        label_codec = "AAC" if codec.startswith("mp4a") else codec.upper()
        variant = " · DRC" if "-drc" in str(fmt["format_id"]) else ""
        bitrate = round(fmt.get("abr") or fmt.get("tbr") or 0)
        result.append(
            AudioFormat(
                id=str(fmt["format_id"]),
                codec=codec,
                lossless=False,
                bitrate=bitrate,
                sample_rate=fmt.get("asr") or 0,
                label=f"{label_codec}{variant} · {bitrate or '?'} кбит/с · с потерями",
            )
        )
    return sorted(result, key=lambda f: ("-drc" in f.id, -f.bitrate))


class YoutubeProvider(Provider):
    source = Source.YOUTUBE

    async def search(self, query, kind):
        def fetch():
            opts = options(self.settings) | {
                "extract_flat": "in_playlist",
                "playlistend": 6,
                "noplaylist": False,
            }
            if kind == "track":
                target = "ytsearch8:" + query
            else:
                section = "albums" if kind == "album" else "community+playlists"
                target = "https://music.youtube.com/search?q=" + quote_plus(query) + "#" + section
            with YoutubeDL(opts) as ydl:
                data = ydl.extract_info(target, download=False)
            entries = [i for i in data.get("entries", []) if i]
            if kind == "track":
                tracks = []
                for entry in entries:
                    if entry.get("ie_key") not in (None, "Youtube"):
                        continue
                    try:
                        tracks.append(youtube_item(entry))
                    except UserError:
                        continue
                return tracks
            result = []
            for entry in entries[:6]:
                url = validate_url(entry.get("url", ""))
                # Music search can return browse IDs without titles. Resolve only one
                # child to read collection metadata, not the entire album/playlist.
                detail_opts = options(self.settings) | {
                    "extract_flat": "in_playlist",
                    "playlistend": 1,
                    "noplaylist": False,
                }
                with YoutubeDL(detail_opts) as ydl:
                    detail = ydl.extract_info(url, download=False)
                result.append(youtube_item(detail, kind))
            return result

        return await bounded_thread(fetch, timeout=44)

    async def resolve(self, url):
        def fetch():
            opts = options(self.settings) | {"extract_flat": "in_playlist", "noplaylist": False}
            with YoutubeDL(opts) as ydl:
                data = ydl.extract_info(url, download=False)
            if "entries" in data:
                kind = (
                    "album"
                    if str(data.get("id", "")).startswith("OLAK")
                    or data.get("title", "").startswith("Album - ")
                    else "playlist"
                )
                summary = youtube_item(data, kind)
                self.collection = collection_summary(
                    kind,
                    summary.title,
                    summary.artist,
                    summary.artwork,
                    data.get("description", ""),
                    data.get("release_year"),
                )
                return data.get("title", "Плейлист"), [youtube_item(i) for i in data["entries"] if i]
            return data.get("title", "Трек"), [youtube_item(data)]

        return await bounded_thread(fetch, timeout=90)

    async def formats(self, item):
        if item.kind != "track":
            raise UserError("Сначала открой список композиций.")

        def fetch():
            with YoutubeDL(options(self.settings)) as ydl:
                data = ydl.extract_info(item.url, download=False)
            return audio_formats(data)

        return await bounded_thread(fetch)

    async def status(self):
        return {
            "source": self.source,
            "state": "unverified",
            "message": "Без аккаунта · качество и доступ проверяются для каждого трека",
        }
