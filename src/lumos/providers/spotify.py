import re
from urllib.parse import urlsplit

import httpx

from ..models import MediaItem, Source
from ..security import UserError
from .base import Provider, collection_summary


def spotify_item(t):
    a = t.get("album", {})
    images = a.get("images", [])
    return MediaItem(
        source=Source.SPOTIFY,
        source_id=t["id"],
        url=t.get("external_urls", {}).get("spotify") or f"https://open.spotify.com/track/{t['id']}",
        title=t["name"],
        artist=", ".join(i["name"] for i in t.get("artists", [])),
        album=a.get("name", ""),
        artwork=images[0]["url"] if images else "",
        duration=t.get("duration_ms", 0) / 1000,
        track_number=t.get("track_number", 0),
        disc_number=t.get("disc_number", 1),
        isrc=t.get("external_ids", {}).get("isrc", ""),
    )


class SpotifyProvider(Provider):
    source = Source.SPOTIFY

    async def resolve(self, url):
        match = re.search(r"/(track|album|playlist)/([a-zA-Z0-9]+)", urlsplit(url).path)
        if not match:
            raise UserError("Нужна полная ссылка open.spotify.com на трек, альбом или плейлист.")
        kind, sid = match.groups()
        client_id, secret = self.secrets.get("spotify_client_id"), self.secrets.get("spotify_client_secret")
        if not client_id or not secret:
            raise UserError(
                "Для чтения Spotify-ссылок добавь Client ID и Client Secret своего Spotify-приложения в «Подключениях». Spotify используется только для метаданных.",
                "auth_required",
            )
        async with httpx.AsyncClient(timeout=20) as client:
            auth = await client.post(
                "https://accounts.spotify.com/api/token",
                auth=(client_id, secret),
                data={"grant_type": "client_credentials"},
            )
            auth.raise_for_status()
            headers = {"Authorization": "Bearer " + auth.json()["access_token"]}

            async def get(endpoint):
                # Never follow a pagination URL to a different host with the bearer token.
                if not endpoint.startswith("https://api.spotify.com/v1/"):
                    raise UserError("Spotify вернул недопустимый адрес.")
                response = await client.get(endpoint, headers=headers)
                response.raise_for_status()
                return response.json()

            data = await get(f"https://api.spotify.com/v1/{kind}s/{sid}")
            if kind == "track":
                return data["name"], [spotify_item(data)]
            images = data.get("images") or []
            self.collection = collection_summary(
                kind,
                data["name"],
                ", ".join(a["name"] for a in data.get("artists", []))
                if kind == "album"
                else data.get("owner", {}).get("display_name", ""),
                images[0]["url"] if images else "",
                data.get("description", ""),
                data.get("release_date") if kind == "album" else None,
            )
            page = data["tracks"]
            result = []
            while True:
                for row in page.get("items", []):
                    t = row.get("track", row) if kind == "playlist" else row
                    if not t or not t.get("id"):
                        continue
                    if kind == "album":
                        t = t | {"album": {k: data.get(k) for k in ("name", "images")}}
                    result.append(spotify_item(t))
                if not page.get("next"):
                    break
                page = await get(page["next"])
            return data["name"], result

    async def status(self):
        configured = bool(self.secrets.get("spotify_client_id") and self.secrets.get("spotify_client_secret"))
        return {
            "source": self.source,
            "state": "unverified" if configured else "disconnected",
            "message": "Метаданные · данные приложения сохранены, доступ ещё не проверен"
            if configured
            else "Метаданные · нужны Client ID и Client Secret",
        }
