from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from lumos.app import create_app
from lumos.security import (
    UserError,
    download_root,
    inside,
    public_error,
    safe_name,
    validate_url,
    validate_wrapper,
)


@pytest.mark.parametrize(
    "url",
    [
        "http://youtube.com/watch?v=x",
        "https://youtube.com.evil.test/watch?v=x",
        "https://127.0.0.1/",
        "file:///C:/test",
        "https://user:secret@youtube.com/watch?v=x",
        "https://youtube.com:8080/watch?v=x",
        "https://youtube.com:bad/watch?v=x",
        "https://example.com/https://youtube.com",
        "https://youtube.com/watch?v=x\n",
    ],
)
def test_reject_unsafe_url(url):
    with pytest.raises(UserError):
        validate_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "https://youtu.be/abc",
        "https://music.apple.com/us/album/name/123?i=456",
        "https://music.yandex.ru/album/123",
        "https://open.spotify.com/album/abc",
    ],
)
def test_supported_links(url):
    assert validate_url(url) == url


def test_tracking_removed():
    assert (
        validate_url("https://www.youtube.com/watch?v=abc&si=tracking")
        == "https://www.youtube.com/watch?v=abc"
    )


@pytest.mark.parametrize(
    "url",
    [
        "http://localhost:8080",
        "https://127.0.0.1:8080",
        "http://10.0.0.1:8080",
        "http://127.0.0.1:8080/key",
        "http://user:pass@127.0.0.1:8080",
    ],
)
def test_wrapper_is_strictly_local(url):
    with pytest.raises(UserError):
        validate_wrapper(url)


def test_path_boundaries(tmp_path):
    with pytest.raises(UserError):
        inside(tmp_path / ".." / "other", tmp_path)
    with pytest.raises(UserError):
        download_root("relative")
    with pytest.raises(UserError):
        download_root(str(Path(tmp_path.anchor)))
    assert safe_name("CON") == "_CON"
    assert "/" not in safe_name("../name")


def test_raw_errors_never_echo_secrets():
    secret = "private-token-signed-url"
    assert secret not in str(public_error(RuntimeError(secret)))
    assert public_error(httpx.ReadTimeout(secret))["code"] == "timeout"

    class UnauthorizedError(Exception):
        pass

    assert public_error(UnauthorizedError(secret))["code"] == "auth_required"


def test_local_api_and_secret_validation(tmp_path, secrets):
    app = create_app(tmp_path, secrets)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        assert client.get("/api/v1/health").status_code == 200
        assert client.get("/api/v1/health", headers={"Host": "evil.test"}).status_code == 403
        assert client.post("/api/v1/search", json={"query": "music"}).status_code == 403
        headers = {"X-Lumos-Client": "web", "Origin": "https://evil.test"}
        assert client.post("/api/v1/search", json={"query": "music"}, headers=headers).status_code == 403
        response = client.put(
            "/api/v1/connections/yandex_token", json={"value": 123}, headers={"X-Lumos-Client": "web"}
        )
        assert response.status_code == 422
        assert "123" not in response.text
        assert "no-store" in response.headers["cache-control"]


@pytest.mark.parametrize(
    "url",
    [
        "https://www.youtube.com/redirect?q=http://127.0.0.1",
        "https://music.apple.com/redirect",
        "https://music.yandex.ru/redirect",
        "https://open.spotify.com/redirect",
    ],
)
def test_service_redirect_paths_rejected(url):
    with pytest.raises(UserError):
        validate_url(url)
