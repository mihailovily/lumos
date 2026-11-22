from .apple import AppleProvider
from .spotify import SpotifyProvider
from .yandex import YandexProvider
from .youtube import YoutubeProvider


def providers(secrets, settings):
    return {
        p.source: p(secrets, settings)
        for p in (YoutubeProvider, YandexProvider, AppleProvider, SpotifyProvider)
    }
