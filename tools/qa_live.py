"""Explicit live YouTube smoke test; never uses the user's normal library."""

import json
import os
import sys
from pathlib import Path

import httpx
from playwright.sync_api import expect, sync_playwright

URL = os.environ.get("LUMOS_QA_URL", "http://127.0.0.1:8765")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    root = Path(__file__).resolve().parents[1] / ".local" / "qa"
    root.mkdir(parents=True, exist_ok=True)
    with httpx.Client(timeout=20, trust_env=False) as client:
        settings = client.get(URL + "/api/v1/settings").json()
        if "qa" not in Path(settings["download_dir"]).parts:
            raise SystemExit(
                "Refusing to write test downloads into the normal library. Set LUMOS_DATA_DIR to .local/qa/live-data."
            )
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000}, device_scale_factor=1)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(URL, wait_until="networkidle")
        page.get_by_role("textbox", name="Ссылка или название музыки").fill(
            "https://www.youtube.com/watch?v=jNQXAC9IVRw"
        )
        page.get_by_role("textbox", name="Ссылка или название музыки").press("Enter")
        trigger = page.locator(".track-row").first.get_by_role("button", name="Действия:", exact=False)
        expect(trigger).to_be_visible(timeout=100000)
        trigger.click()
        page.get_by_role("menuitem", name="Выбрать качество", exact=True).click()
        expect(page.locator("input[type=radio]").first).to_be_visible(timeout=100000)
        page.locator("input[type=radio]").first.check()
        page.screenshot(path=str(root / "quality-live.png"), full_page=True)
        page.get_by_role("button", name="Выбрать", exact=True).click()
        page.get_by_role("button", name="Скачать выбранное", exact=True).click()
        expect(page.locator(".job-status.complete").first).to_be_visible(timeout=180000)
        page.screenshot(path=str(root / "download-live.png"), full_page=True)
        page.get_by_role("button", name="Моя музыка", exact=True).click()
        expect(page.locator(".library-card").first).to_be_visible()
        page.screenshot(path=str(root / "library-live.png"), full_page=True)
        print("BROWSER_ERRORS", errors)
        assert not errors
        browser.close()
    with httpx.Client(timeout=20, trust_env=False) as client:
        files = client.get(URL + "/api/v1/files").json()
        assert files and all(Path(job["path"]).is_file() for job in files)
        print(
            "LIVE_FILES",
            json.dumps(
                [{"title": j["item"]["title"], "actual": j["actual"]} for j in files], ensure_ascii=False
            ),
        )
        response = client.get(URL + "/api/v1/files/" + files[0]["id"])
        assert response.status_code == 200 and len(response.content) > 1000
        report = {
            "passed": True,
            "flow": "Browser → live API → YouTube → isolated worker → verified audio → library → file download",
            "files": files,
            "browser_errors": errors,
        }
        (root / "live-report.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
        )


if __name__ == "__main__":
    main()
