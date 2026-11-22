import pytest

from lumos.models import AudioFormat, MediaItem, Source


class FakeSecrets:
    def __init__(self):
        self.values = {}

    def get(self, name):
        return self.values.get(name)

    def set(self, name, value):
        self.values[name] = value

    def delete(self, name):
        self.values.pop(name, None)


@pytest.fixture
def secrets():
    return FakeSecrets()


@pytest.fixture
def item():
    return MediaItem(
        id="test-item",
        source=Source.YOUTUBE,
        source_id="jNQXAC9IVRw",
        url="https://www.youtube.com/watch?v=jNQXAC9IVRw",
        title="Test track",
        artist="Artist",
        album="Album",
        duration=1,
    )


@pytest.fixture
def fmt():
    return AudioFormat(id="251", codec="opus", label="Opus", lossless=False, bitrate=128)
