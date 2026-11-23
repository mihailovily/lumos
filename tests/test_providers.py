import inspect
from types import SimpleNamespace

import pytest

from lumos.models import Settings
from lumos.providers.apple import apple_item, stream_format
from lumos.providers.spotify import spotify_item
from lumos.providers.yandex import YandexProvider, yandex_format
from lumos.providers.youtube import YoutubeProvider, audio_formats, youtube_item
from lumos.security import UserError


def test_youtube_filters_video_and_drm():
    data = {
        "formats": [
            {"format_id": "251", "acodec": "opus", "vcodec": "none", "abr": 128, "asr": 48000},
            {"format_id": "18", "acodec": "aac", "vcodec": "h264"},
            {"format_id": "drm", "acodec": "aac", "vcodec": "none", "has_drm": True},
        ]
    }
    formats = audio_formats(data)
    assert len(formats) == 1 and not formats[0].lossless
    assert formats[0].id == "251"


def test_youtube_flat_result():
    item = youtube_item(
        {"id": "abc", "title": "Test", "duration": 12, "url": "https://www.youtube.com/watch?v=abc"}
    )
    assert item.duration == 12 and item.kind == "track"


def test_yandex_lossy_fallback_is_never_labelled_flac():
    fmt = yandex_format(
        SimpleNamespace(file_format=SimpleNamespace(codec=SimpleNamespace(name="AAC")), bitrate=192)
    )
    assert not fmt.lossless and fmt.id == "aac:192"


def test_yandex_flac():
    fmt = yandex_format(
        SimpleNamespace(file_format=SimpleNamespace(codec=SimpleNamespace(name="FLAC")), bitrate=0)
    )
    assert fmt.lossless and "FLAC" in fmt.label


def test_apple_metadata_and_quality():
    item = apple_item(
        {
            "id": "123",
            "type": "songs",
            "attributes": {
                "name": "Song",
                "artistName": "Artist",
                "durationInMillis": 10000,
                "isrc": "ISRC",
                "artwork": {"url": "https://is1-ssl.mzstatic.com/{w}x{h}.jpg"},
            },
        }
    )
    assert item.duration == 10 and item.isrc == "ISRC"
    assert "{w}" not in item.artwork
    assert stream_format(SimpleNamespace(codec="alac-hires", bitrate=1000000)).lossless
    assert not stream_format(SimpleNamespace(codec="aac", bitrate=256000)).lossless


def test_spotify_normalization():
    item = spotify_item(
        {
            "id": "123",
            "name": "Track",
            "artists": [{"name": "A"}],
            "album": {"name": "Album"},
            "duration_ms": 123000,
            "external_ids": {"isrc": "TEST"},
        }
    )
    assert item.source == "spotify" and item.duration == 123 and item.isrc == "TEST"


async def test_missing_yandex_auth(secrets, tmp_path):
    provider = YandexProvider(secrets, Settings(download_dir=str(tmp_path)))
    with pytest.raises(UserError, match="Подключи"):
        await provider.search("test", "track")


async def test_youtube_album_search_reads_collection_metadata(secrets, tmp_path, monkeypatch):
    from lumos.providers import youtube

    calls = []

    class FakeYoutubeDL:
        def __init__(self, opts):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def extract_info(self, target, download=False):
            calls.append(target)
            if "/search?" in target:
                return {"entries": [{"id": "MPREtest", "url": "https://music.youtube.com/browse/MPREtest"}]}
            return {
                "id": "OLAKtest",
                "title": "Album",
                "webpage_url": "https://www.youtube.com/playlist?list=OLAKtest",
            }

    monkeypatch.setattr(youtube, "YoutubeDL", FakeYoutubeDL)
    provider = YoutubeProvider(secrets, Settings(download_dir=str(tmp_path)))
    results = await provider.search("Album", "album")
    assert results[0].title == "Album" and results[0].kind == "album"
    assert "#albums" in calls[0]


def test_installed_gamdl_contract():
    from gamdl.api import AppleMusicApi
    from gamdl.api.wrapper import WrapperApi
    from gamdl.download import Downloader
    from gamdl.media import Song, SongCodec

    assert SongCodec("alac-hires").value == "alac-hires"
    assert "codec" in inspect.signature(Song.get_stream).parameters
    assert "progress_callback" in inspect.signature(Downloader.download).parameters
    assert callable(AppleMusicApi.iter_album_tracks)
    with pytest.raises(Exception):
        WrapperApi.validate_info({"version": "legacy"})


def test_collection_summary_strips_html_and_preserves_year():
    from lumos.providers.base import collection_summary

    summary = collection_summary(
        "playlist",
        "Playlist",
        "Author",
        "https://example.test/cover.jpg",
        "<p>Rock &amp; roll</p>",
        "2026-11-23",
    )
    assert summary.description == "Rock & roll"
    assert summary.year == "2026"
    assert summary.artwork == "https://example.test/cover.jpg"


@pytest.mark.asyncio
async def test_youtube_channel_does_not_break_track_search(monkeypatch, secrets, tmp_path):
    from lumos.providers import youtube

    class FakeDL:
        def __init__(self, *_):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def extract_info(self, *_args, **_kwargs):
            return {
                "entries": [
                    {
                        "id": "channel",
                        "ie_key": "YoutubeTab",
                        "url": "https://www.youtube.com/channel/channel",
                    },
                    {
                        "id": "abc",
                        "ie_key": "Youtube",
                        "title": "Good",
                        "url": "https://www.youtube.com/watch?v=abc",
                    },
                    {"id": "bad", "ie_key": "Youtube", "url": "https://example.com/watch?v=bad"},
                ]
            }

    monkeypatch.setattr(youtube, "YoutubeDL", FakeDL)
    provider = YoutubeProvider(secrets, Settings(download_dir=str(tmp_path)))
    found = await provider.search("saypink", "track")
    assert len(found) == 1 and found[0].source_id == "abc"
