from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class Source(StrEnum):
    YOUTUBE = "youtube"
    YANDEX = "yandex"
    APPLE = "apple"
    SPOTIFY = "spotify"


class MediaItem(BaseModel):
    id: str = ""
    source: Source
    source_id: str
    url: str
    kind: Literal["track", "album", "playlist"] = "track"
    title: str
    artist: str = ""
    album: str = ""
    artwork: str = ""
    duration: float = 0
    track_number: int = 0
    disc_number: int = 1
    isrc: str = ""
    version: str = ""
    match_score: float | None = None
    match_note: str = ""


class CollectionSummary(BaseModel):
    kind: Literal["track", "album", "playlist"]
    title: str
    artist: str = ""
    artwork: str = ""
    description: str = ""
    year: str | None = None
    track_count: int = 0
    duration: float = 0


class AudioFormat(BaseModel):
    id: str
    codec: str
    label: str
    lossless: bool
    bitrate: int = 0
    sample_rate: int = 0
    bit_depth: int = 0


class ResolveRequest(BaseModel):
    url: str = Field(min_length=8, max_length=2000)


class JobRequest(BaseModel):
    item_id: str
    format_id: str


class BatchRequest(BaseModel):
    items: list[JobRequest] = Field(min_length=1, max_length=500)


class Settings(BaseModel):
    search_sources: list[Literal["youtube", "yandex", "apple"]] = Field(
        default_factory=lambda: ["youtube", "yandex", "apple"], min_length=1, max_length=3
    )

    @field_validator("search_sources")
    @classmethod
    def unique_sources(cls, value):
        return list(dict.fromkeys(value))

    download_dir: str
    theme: Literal["light", "dark", "system"] = "system"
    storefront: str = Field(default="us", pattern=r"^[a-z]{2}$")
    wrapper_url: str = "http://127.0.0.1:8080"
    ffmpeg_path: str = ""
    deno_path: str = ""


class CredentialRequest(BaseModel):
    value: str = Field(min_length=1, max_length=20000)


class AppleLogin(BaseModel):
    username: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=2000)


class AppleChallenge(BaseModel):
    challenge_id: str = Field(min_length=1, max_length=500)
    code: str = Field(pattern=r"^\d{6}$")


class FileDeleteRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=5000)
