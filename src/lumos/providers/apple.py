import asyncio
import re
from contextlib import AsyncExitStack, asynccontextmanager
from urllib.parse import parse_qs, urlsplit

import httpx

from ..models import AudioFormat, MediaItem, Source
from ..security import UserError, validate_wrapper
from .base import Provider, collection_summary


def apple_item(obj):
    a = obj.get("attributes", {})
    kind = {"albums": "album", "playlists": "playlist"}.get(obj.get("type"), "track")
    art = a.get("artwork", {}).get("url", "")
    art = art.replace("{w}", "600").replace("{h}", "600").replace("{f}", "jpg")
    return MediaItem(
        source=Source.APPLE,
        source_id=str(obj["id"]),
        kind=kind,
        url=a.get("url") or f"https://music.apple.com/us/song/{obj['id']}",
        title=a.get("name", "Без названия"),
        artist=a.get("artistName", a.get("curatorName", "")),
        album=a.get("albumName", ""),
        duration=a.get("durationInMillis", 0) / 1000,
        artwork=art,
        isrc=a.get("isrc", ""),
        track_number=a.get("trackNumber", 0),
        disc_number=a.get("discNumber", 1),
    )


@asynccontextmanager
async def apple_session(settings, secrets, authenticated=False):
    from gamdl.api import AppleMusicApi
    from gamdl.api.wrapper import WrapperApi

    async with AsyncExitStack() as stack:
        wrapper = None
        if authenticated:
            wrapper = await WrapperApi.create(base_url=validate_wrapper(settings.wrapper_url))
            await stack.enter_async_context(wrapper)
            api = await AppleMusicApi.from_wrapper(wrapper, storefront=settings.storefront)
        else:
            api = await AppleMusicApi.create(
                storefront=settings.storefront, media_user_token=secrets.get("apple_token")
            )
        await stack.enter_async_context(api)
        yield api, wrapper


async def apple_song(api, source_id):
    from gamdl.media import MediaResolver

    async for song in MediaResolver(api).from_song(source_id):
        return song
    raise UserError("Трек не найден.", "unavailable")


def stream_format(stream):
    raw = str(stream.codec.value if hasattr(stream.codec, "value") else stream.codec)
    bitrate = round((stream.bitrate or 0) / 1000)
    lossless = raw.startswith("alac")
    return AudioFormat(
        id=raw,
        codec=raw,
        lossless=lossless,
        bitrate=bitrate,
        label=("ALAC Hi-Res" if "hires" in raw else "ALAC") + " · без потерь"
        if lossless
        else f"AAC · {bitrate or '?'} кбит/с · с потерями",
    )


class AppleProvider(Provider):
    source = Source.APPLE

    async def search(self, query, kind):
        async with apple_session(self.settings, self.secrets) as (api, _):
            key = {"track": "songs", "album": "albums", "playlist": "playlists"}[kind]
            data = await api.get_search_results(query, types=key, limit=12)
            return [apple_item(i) for i in data.get("results", {}).get(key, {}).get("data", [])]

    async def resolve(self, url):
        u = urlsplit(url)
        track_id = parse_qs(u.query).get("i", [None])[0]
        if track_id:
            kind, sid = "track", track_id
        elif m := re.search(r"/(album|song|playlist)/(?:[^/]+/)?([a-zA-Z0-9.-]+)/?$", u.path):
            kind, sid = m.groups()
            kind = "track" if kind == "song" else kind
        else:
            raise UserError("Не удалось определить трек, альбом или плейлист Apple Music.")
        async with apple_session(self.settings, self.secrets) as (api, _):
            if kind == "track":
                data = await api.get_song(sid)
                items = [apple_item(i) for i in data.get("data", [])]
                return items[0].title if items else "Трек", items
            response = await (api.get_album(sid) if kind == "album" else api.get_playlist(sid))
            resource = response.get("data", [{}])[0]
            attributes = resource.get("attributes", {})
            title = attributes.get("name", "Музыка")
            summary = apple_item(resource)
            description = attributes.get("description") or attributes.get("editorialNotes") or {}
            self.collection = collection_summary(
                kind,
                title,
                summary.artist,
                summary.artwork,
                description.get("standard", description.get("short", ""))
                if isinstance(description, dict)
                else description,
                attributes.get("releaseDate") if kind == "album" else None,
            )
            iterator = api.iter_album_tracks(sid) if kind == "album" else api.iter_playlist_tracks(sid)
            return title, [apple_item(i) async for i in iterator if i.get("type") == "songs"]

    async def formats(self, item):
        from gamdl.media import SongCodec

        async with apple_session(self.settings, self.secrets, authenticated=True) as (api, wrapper):
            song = await apple_song(api, item.source_id)
            formats = {}
            errors = []
            for codec in ("alac-hires", "alac-lossless", "aac"):
                try:
                    stream = await song.get_stream(codec=SongCodec(codec), wrapper_api=wrapper)
                    fmt = stream_format(stream)
                    formats[fmt.id] = fmt
                except Exception as error:
                    errors.append(error)
            if not formats and errors:
                raise errors[0]
            return list(formats.values())

    async def wrapper_request(self, method, path, payload=None):
        base = validate_wrapper(self.settings.wrapper_url)
        async with httpx.AsyncClient(timeout=90, trust_env=False) as client:
            response = await client.request(method, base + path, json=payload)
            if response.status_code not in (200, 202):
                raise UserError("Wrapper отклонил запрос. Проверь состояние и данные входа.", "wrapper_error")
            data = response.json()
            if response.status_code == 202:
                return {"state": "challenge", "challenge_id": data.get("challenge_id", "")}
            return {"state": "connected"}

    async def status(self):
        from gamdl.api.wrapper import WrapperApi

        async with httpx.AsyncClient(timeout=4, trust_env=False) as client:
            try:
                response = await client.get(validate_wrapper(self.settings.wrapper_url) + "/info")
                response.raise_for_status()
                try:
                    WrapperApi.validate_info(response.json())
                except Exception:
                    return {
                        "source": self.source,
                        "state": "incompatible",
                        "message": "Нужен совместимый Wrapper v2 1.0.0. Открой инструкцию подключения.",
                    }
                async with asyncio.timeout(10):
                    async with apple_session(self.settings, self.secrets, authenticated=True) as (api, _):
                        active = api.active_subscription
                return {
                    "source": self.source,
                    "state": "connected",
                    "subscription": active,
                    "message": "Wrapper и авторизация проверены · загрузка ещё не проверена",
                }
            except httpx.ConnectError:
                return {
                    "source": self.source,
                    "state": "disconnected",
                    "message": "Запусти локальный Wrapper v2 1.0.0 для скачивания ALAC/AAC. Поиск доступен отдельно.",
                }
