import json

from fastapi.testclient import TestClient

from lumos.app import create_app
from lumos.store import Store


def test_existing_settings_default_sources_and_persistence(tmp_path, secrets):
    store = Store(tmp_path)
    legacy = store.settings().model_dump()
    legacy.pop("search_sources")
    with store.connect() as db:
        db.execute("UPDATE settings SET value=? WHERE id=1", (json.dumps(legacy),))
    app = create_app(tmp_path, secrets)
    with TestClient(app, base_url="http://127.0.0.1", headers={"X-Lumos-Client": "web"}) as client:
        settings = client.get("/api/v1/settings").json()
        assert settings["search_sources"] == ["youtube", "yandex", "apple"]
        response = client.put("/api/v1/settings", json={**settings, "search_sources": ["yandex"]})
        assert response.status_code == 200
        assert response.json()["search_sources"] == ["yandex"]
        assert response.json()["theme"] == legacy["theme"]
        assert response.json()["download_dir"] == legacy["download_dir"]
    assert Store(tmp_path).settings().search_sources == ["yandex"]


def test_invalid_search_settings_do_not_replace_saved_selection(tmp_path, secrets):
    app = create_app(tmp_path, secrets)
    with TestClient(app, base_url="http://127.0.0.1", headers={"X-Lumos-Client": "web"}) as client:
        settings = client.get("/api/v1/settings").json()
        for sources in [[], ["spotify"], ["unknown"]]:
            response = client.put("/api/v1/settings", json={**settings, "search_sources": sources})
            assert response.status_code == 422
        assert client.get("/api/v1/settings").json()["search_sources"] == settings["search_sources"]
