import subprocess

import pytest

from lumos.models import AudioFormat
from lumos.security import UserError
from lumos.worker import verify_audio


@pytest.fixture(scope="module")
def audio_files(tmp_path_factory):
    import imageio_ffmpeg

    root = tmp_path_factory.mktemp("audio")
    for suffix, codec in [
        ("flac", "flac"),
        ("m4a", "aac"),
        ("alac.m4a", "alac"),
        ("flac.m4a", "flac"),
        ("opus", "libopus"),
    ]:
        subprocess.run(
            [
                imageio_ffmpeg.get_ffmpeg_exe(),
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=1",
                "-c:a",
                codec,
                "-strict",
                "-2",
                *(["-f", "mp4"] if suffix == "flac.m4a" else []),
                str(root / ("tone." + suffix)),
            ],
            check=True,
        )
    return root


def test_real_audio_lossless_validation(audio_files):
    fmt = AudioFormat(id="flac", codec="flac", label="FLAC", lossless=True)
    info = verify_audio(audio_files / "tone.flac", fmt, 1)
    assert info["lossless"] and info["duration"] > 0 and info["sample_rate"] == 44100


def test_aac_cannot_masquerade_as_lossless(audio_files):
    fmt = AudioFormat(id="flac", codec="flac", label="FLAC", lossless=True)
    with pytest.raises(UserError, match="Качество"):
        verify_audio(audio_files / "tone.m4a", fmt, 1)


def test_invalid_audio_rejected(tmp_path):
    path = tmp_path / "bad.flac"
    path.write_bytes(b"not audio")
    with pytest.raises(Exception):
        verify_audio(path, AudioFormat(id="flac", codec="flac", label="FLAC", lossless=True))


def test_alac_is_verified_as_lossless(audio_files):
    fmt = AudioFormat(id="alac-lossless", codec="alac-lossless", label="ALAC", lossless=True)
    info = verify_audio(audio_files / "tone.alac.m4a", fmt, 1)
    assert info["lossless"] and info["codec"] == "alac"


def test_standard_alac_cannot_masquerade_as_hires(audio_files):
    fmt = AudioFormat(id="alac-hires", codec="alac-hires", label="Hi-Res", lossless=True)
    with pytest.raises(UserError, match="Hi-Res"):
        verify_audio(audio_files / "tone.alac.m4a", fmt, 1)


def test_flac_in_mp4_is_verified_as_lossless(audio_files):
    # Yandex returns FLAC inside MP4 as well as native FLAC.
    fmt = AudioFormat(id="flac:0", codec="flac", label="FLAC", lossless=True)
    info = verify_audio(audio_files / "tone.flac.m4a", fmt, 1)
    assert info["lossless"] and info["codec"].lower() == "flac"
    assert info["sample_rate"] == 44100 and info["bit_depth"] == 16


def test_flac_in_mp4_cannot_be_accepted_as_selected_lossy(audio_files):
    fmt = AudioFormat(id="aac:256", codec="aac", label="AAC", lossless=False)
    with pytest.raises(UserError, match="Качество"):
        verify_audio(audio_files / "tone.flac.m4a", fmt, 1)


def test_opus_decoding_rate_is_not_missing_metadata(audio_files):
    fmt = AudioFormat(id="251", codec="opus", label="Opus", lossless=False, sample_rate=48000)
    info = verify_audio(audio_files / "tone.opus", fmt, 1)
    assert info["codec"] == "opus" and info["sample_rate"] == 48000
    assert not info["lossless"]


def test_real_lower_sample_rate_is_still_rejected(audio_files):
    fmt = AudioFormat(id="140", codec="aac", label="AAC", lossless=False, sample_rate=48000)
    with pytest.raises(UserError, match="Частота"):
        verify_audio(audio_files / "tone.m4a", fmt, 1)
