"""Isolated JSON-lines download worker. Never emit raw provider output or secrets."""

import asyncio
import contextlib
import json
import logging
import os
import sys
from pathlib import Path

from .models import AudioFormat, MediaItem, Settings, Source
from .security import Secrets, UserError, inside, public_error, validate_url

PROTOCOL_OUT = sys.stdout
CURRENT_STAGE = "Подготовка"


def emit(**event):
    global CURRENT_STAGE
    if "stage" in event:
        CURRENT_STAGE = event["stage"]
    PROTOCOL_OUT.write(json.dumps(event, ensure_ascii=True) + "\n")
    PROTOCOL_OUT.flush()


def verify_audio(path: Path, fmt: AudioFormat, expected_duration: float = 0):
    import mutagen
    from mutagen.flac import FLAC
    from mutagen.mp4 import MP4
    from mutagen.oggopus import OggOpus

    audio = mutagen.File(path)
    if audio is None or audio.info.length <= 0:
        raise UserError("Получен повреждённый или пустой аудиофайл.", "invalid_audio")
    codec = getattr(audio.info, "codec", "") or type(audio).__name__.lower()
    lossless = isinstance(audio, FLAC) or isinstance(audio, MP4) and codec.lower() in {"alac", "flac"}
    if fmt.lossless != lossless:
        raise UserError(
            "Качество полученного файла отличается от выбранного. Файл не добавлен в библиотеку.",
            "quality_changed",
        )
    if fmt.id == "alac-hires" and getattr(audio.info, "sample_rate", 0) <= 48000:
        raise UserError(
            "Вместо Hi-Res получена запись с меньшей частотой. Файл не добавлен в библиотеку.",
            "quality_changed",
        )
    # OggOpusInfo has no sample_rate attribute; Opus decodes at 48 kHz.
    sample_rate = 48000 if isinstance(audio, OggOpus) else getattr(audio.info, "sample_rate", 0)
    if isinstance(audio, OggOpus):
        codec = "opus"
    if fmt.sample_rate and sample_rate and sample_rate < fmt.sample_rate:
        raise UserError("Частота аудиофайла ниже выбранной. Проверь качество заново.", "quality_changed")
    if expected_duration and abs(audio.info.length - expected_duration) > max(12, expected_duration * 0.1):
        raise UserError(
            "Длительность полученного файла отличается от трека. Проверь выбранную версию.",
            "duration_changed",
        )
    return {
        "codec": codec,
        "lossless": lossless,
        "duration": round(audio.info.length, 2),
        "sample_rate": sample_rate,
        "bit_depth": getattr(audio.info, "bits_per_sample", 0),
        "bitrate": round(getattr(audio.info, "bitrate", 0) / 1000),
        "size": path.stat().st_size,
    }


def youtube_download(item, fmt, settings, stage):
    from yt_dlp import YoutubeDL

    from .providers.base import ffmpeg
    from .providers.youtube import audio_formats, options

    def progress(data):
        if data.get("status") == "downloading":
            total = data.get("total_bytes") or data.get("total_bytes_estimate") or 0
            emit(
                progress=min(88, data.get("downloaded_bytes", 0) / total * 88) if total else 15,
                stage="Скачивание аудио",
            )

    def postprocess(data):
        if data.get("status") == "started":
            emit(progress=90, stage="Обработка аудио, обложки и тегов")

    opts = options(settings) | {
        "skip_download": False,
        "format": fmt.id,
        "outtmpl": str(stage / "audio.%(ext)s"),
        "ffmpeg_location": ffmpeg(settings),
        "progress_hooks": [progress],
        "postprocessor_hooks": [postprocess],
        "writethumbnail": True,
        "postprocessors": [
            {"key": "FFmpegExtractAudio", "preferredcodec": "best"},
            {"key": "FFmpegMetadata", "add_metadata": True},
            {"key": "EmbedThumbnail"},
        ],
    }
    with YoutubeDL(opts) as ydl:
        data = ydl.extract_info(item.url, download=False)
        available = {f.id: f for f in audio_formats(data)}
        if fmt.id not in available or available[fmt.id].codec != fmt.codec:
            raise UserError("Выбранный формат больше недоступен. Проверь качество заново.", "quality_changed")
        data.update(
            {
                "track": item.title,
                "artist": item.artist,
                "album": item.album,
                "track_number": item.track_number or None,
                "disc_number": item.disc_number,
            }
        )
        ydl.process_ie_result(data, download=True)
    files = [p for p in stage.iterdir() if p.suffix in (".m4a", ".opus", ".mp3", ".ogg", ".flac")]
    if len(files) != 1:
        raise UserError("Загрузчик не создал готовый аудиофайл.", "invalid_audio")
    return files[0]


def yandex_download(item, fmt, settings, stage):
    from ymd import core

    from .providers.yandex import YandexProvider, yandex_format

    client = YandexProvider(Secrets(), settings).client()
    track = client.tracks(item.source_id)[0]
    level = core.CoreTrackQuality.LOSSLESS if fmt.lossless else core.CoreTrackQuality.NORMAL
    downloadable = core.to_downloadable_track(track, level, stage / "audio")
    if yandex_format(downloadable.download_info).id != fmt.id:
        raise UserError("Сервис изменил доступное качество. Выбери формат заново.", "quality_changed")
    emit(progress=15, stage="Скачивание и запись тегов")
    core.download_track(downloadable, embed_cover=True, covers_cache={}, cover_resolution=1000)
    return downloadable.path


async def apple_download(item, fmt, settings, stage):
    from gamdl.download import Downloader
    from gamdl.media import Song, SongCodec

    from .providers.apple import apple_session

    async with apple_session(settings, Secrets(), authenticated=True) as (api, wrapper):
        media = Song.from_id(item.source_id, api=api)
        target = stage / "audio.m4a"

        def progress(event):
            emit(progress=min(88, event.stream.percentage * 0.88), stage="Скачивание Apple Music")

        downloader = Downloader(wrapper_api=wrapper, temp_path=stage / "segments")
        await downloader.download(
            media,
            output=target,
            codec=SongCodec(fmt.id),
            include_cover=True,
            save_lyrics=False,
            progress_callback=progress,
        )
        return target


def run(payload):
    item = MediaItem.model_validate(payload["item"])
    fmt = AudioFormat.model_validate(payload["format"])
    settings = Settings.model_validate(payload["settings"])
    validate_url(item.url)
    stage = Path(payload["stage"]).resolve()
    stage.mkdir(parents=True, exist_ok=True)
    emit(progress=2, stage="Проверка источника")
    if item.source == Source.YOUTUBE:
        path = youtube_download(item, fmt, settings, stage)
    elif item.source == Source.YANDEX:
        path = yandex_download(item, fmt, settings, stage)
    elif item.source == Source.APPLE:
        path = asyncio.run(apple_download(item, fmt, settings, stage))
    else:
        raise UserError("Этот сервис используется только для метаданных.")
    path = inside(Path(path), stage)
    emit(progress=94, stage="Проверка аудиофайла")
    actual = verify_audio(path, fmt, item.duration)
    emit(result={"staged_path": str(path), "actual": actual})


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    logging.disable(logging.CRITICAL)
    payload = json.loads(sys.stdin.readline())
    with open(os.devnull, "w") as sink, contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
        try:
            run(payload)
        except Exception as error:
            emit(error=public_error(error), error_stage=CURRENT_STAGE)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
