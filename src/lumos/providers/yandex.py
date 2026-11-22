import re
from urllib.parse import urlsplit

from ..models import AudioFormat, MediaItem, Source
from ..security import UserError
from .base import Provider, bounded_thread, collection_summary, cover_url


def yandex_item(track):
    albums = track.albums or []
    album = albums[0] if albums else None
    pos = getattr(album, "track_position", None)
    version = getattr(track, "version", None) or ""
    cover = getattr(track, "cover_uri", None) or getattr(album, "cover_uri", None) or ""
    return MediaItem(
        source=Source.YANDEX,
        source_id=str(track.id),
        url=f"https://music.yandex.ru/album/{album.id if album else 0}/track/{track.id}",
        title=track.title or "Без названия",
        artist=", ".join(a.name for a in track.artists or []),
        album=album.title if album else "",
        version=version,
        duration=(track.duration_ms or 0) / 1000,
        track_number=getattr(pos, "index", 0) or 0,
        disc_number=getattr(pos, "volume", 1) or 1,
        artwork="https://" + cover.replace("%%", "600x600") if cover else "",
    )


def yandex_format(info):
    codec = info.file_format.codec.name.lower()
    lossless = codec == "flac"
    bitrate = info.bitrate or 0
    return AudioFormat(
        id=codec + ":" + str(bitrate),
        codec=codec,
        lossless=lossless,
        bitrate=bitrate,
        label="FLAC · без потерь" if lossless else f"{codec.upper()} · {bitrate or '?'} кбит/с · с потерями",
    )


class YandexProvider(Provider):
    source = Source.YANDEX

    def client(self):
        from yandex_music import Client

        token = self.secrets.get("yandex_token")
        if not token:
            raise UserError("Подключи Яндекс Музыку в разделе «Подключения».", "auth_required")
        client = Client(token)
        client.request.set_timeout(20)
        return client.init()

    async def search(self, query, kind):
        def fetch():
            client = self.client()
            response = client.search(
                query, type_={"track": "track", "album": "album", "playlist": "playlist"}[kind]
            )
            group = getattr(
                response, {"track": "tracks", "album": "albums", "playlist": "playlists"}[kind], None
            )
            items = (group.results if group else [])[:12]
            if kind == "track":
                return [yandex_item(t) for t in items]
            out = []
            for obj in items:
                pid = str(obj.id) if kind == "album" else f"{obj.owner.login}/{obj.kind}"
                cover = getattr(obj, "cover_uri", "") or ""
                if not cover and kind == "playlist":
                    cover = getattr(getattr(obj, "cover", None), "uri", "") or ""
                out.append(
                    MediaItem(
                        source=self.source,
                        source_id=pid,
                        kind=kind,
                        title=obj.title or "Без названия",
                        artist=", ".join(a.name for a in getattr(obj, "artists", []) or []),
                        url=f"https://music.yandex.ru/album/{pid}"
                        if kind == "album"
                        else f"https://music.yandex.ru/users/{obj.owner.login}/playlists/{obj.kind}",
                        artwork="https://" + cover.replace("%%", "600x600") if cover else "",
                    )
                )
            return out

        return await bounded_thread(fetch)

    async def resolve(self, url):
        path = urlsplit(url).path

        def fetch():
            client = self.client()
            if match := re.search(r"/track/(\d+)", path):
                tracks = client.tracks(match[1])
                return tracks[0].title, [yandex_item(t) for t in tracks]
            if match := re.search(r"/album/(\d+)", path):
                album = client.albums_with_tracks(match[1])
                self.collection = collection_summary(
                    "album",
                    album.title,
                    ", ".join(a.name for a in album.artists or []),
                    cover_url(getattr(album, "cover_uri", "")),
                    year=getattr(album, "year", None),
                )
                return album.title, [yandex_item(t) for volume in album.volumes or [] for t in volume]
            if match := re.search(r"/users/([^/]+)/playlists/(\d+)", path):
                playlist = client.users_playlists(match[2], match[1])
            elif match := re.search(r"/playlists/([a-zA-Z0-9-]+)", path):
                playlist = client.playlist(match[1])
            else:
                raise UserError("Нужна ссылка на трек, альбом или плейлист Яндекс Музыки.")
            cover = getattr(playlist, "cover", None)
            owner = getattr(playlist, "owner", None)
            self.collection = collection_summary(
                "playlist",
                playlist.title,
                getattr(owner, "name", "") or getattr(owner, "login", ""),
                cover_url(getattr(cover, "uri", "")),
                getattr(playlist, "description", ""),
            )
            short = playlist.fetch_tracks()
            full = []
            for offset in range(0, len(short), 50):
                full.extend(client.tracks([str(t.id) for t in short[offset : offset + 50]]))
            return playlist.title, [yandex_item(t) for t in full]

        return await bounded_thread(fetch, timeout=90)

    async def formats(self, item):
        def fetch():
            from ymd.api import ApiTrackQuality, get_download_info

            track = self.client().tracks(item.source_id)[0]
            if not track.available:
                raise UserError("Трек недоступен для этого аккаунта или региона.", "unavailable")
            result = {}
            for level in (ApiTrackQuality.LOSSLESS, ApiTrackQuality.NORMAL):
                fmt = yandex_format(get_download_info(track, level))
                result[fmt.id] = fmt
            return list(result.values())

        return await bounded_thread(fetch)

    async def status(self):
        if not self.secrets.get("yandex_token"):
            return {
                "source": self.source,
                "state": "disconnected",
                "message": "Подключи аккаунт с активным Плюсом",
            }
        client = await bounded_thread(self.client)
        subscription = bool(client.me and client.me.plus and client.me.plus.has_plus)
        return {
            "source": self.source,
            "state": "connected",
            "subscription": subscription,
            "message": "Авторизация проверена · загрузка ещё не проверена"
            if subscription
            else "Авторизация проверена · наличие Плюса не подтверждено",
        }
