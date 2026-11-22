from lumos.matching import match


def test_isrc_match(item):
    reference = item.model_copy(update={"isrc": "ABC123"})
    candidate = item.model_copy(update={"isrc": "ABC123", "title": "Localized title"})
    assert match(reference, candidate)[0] == 1


def test_edition_mismatch(item):
    same = match(item, item)[0]
    live = match(item, item.model_copy(update={"title": "Test track (Live)"}))
    assert live[0] < same
    assert live[1] == "Отличается версия записи"


def test_duration_mismatch(item):
    _, note = match(item, item.model_copy(update={"duration": 90}))
    assert note == "Отличается длительность"
