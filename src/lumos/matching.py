import re
import unicodedata
from difflib import SequenceMatcher

from .models import MediaItem

EDITIONS = ("live", "remix", "remaster", "acoustic", "instrumental", "karaoke", "sped up", "slowed")


def normalized(value):
    return re.sub(r"[^\w ]", " ", unicodedata.normalize("NFKC", value).casefold()).strip()


def edition(item):
    value = normalized(item.title + " " + item.version)
    return {word for word in EDITIONS if word in value}


def match(reference: MediaItem, candidate: MediaItem):
    if reference.isrc and candidate.isrc and reference.isrc == candidate.isrc:
        return 1.0, "Совпадает ISRC"
    title = SequenceMatcher(None, normalized(reference.title), normalized(candidate.title)).ratio()
    artist = SequenceMatcher(None, normalized(reference.artist), normalized(candidate.artist)).ratio()
    score = title * 0.65 + artist * 0.35
    note = "Проверь исполнителя и версию"
    if edition(reference) != edition(candidate):
        score *= 0.6
        note = "Отличается версия записи"
    elif reference.duration and candidate.duration and abs(reference.duration - candidate.duration) > 8:
        score *= 0.75
        note = "Отличается длительность"
    elif score > 0.85:
        note = "Похоже на исходную запись"
    return round(score, 3), note
