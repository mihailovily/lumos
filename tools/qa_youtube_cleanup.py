"""Explicit live regression for the two reported videos; isolated QA server only."""

import json
import os
import subprocess
from pathlib import Path

import httpx
import imageio_ffmpeg
import mutagen
from playwright.sync_api import expect, sync_playwright


def main():
    base = os.environ.get("LUMOS_QA_URL", "http://127.0.0.1:8766")
    root = Path(__file__).resolve().parents[1] / ".local/qa/cleanup"
    root.mkdir(parents=True, exist_ok=True)
    client = httpx.Client(
        base_url=base, timeout=30, trust_env=False, headers={"X-Lumos-Client": "web", "Origin": base}
    )
    settings = client.get("/api/v1/settings").json()
    assert "qa" in Path(settings["download_dir"]).parts, "Only isolated QA data is allowed"
    client.put("/api/v1/settings", json={**settings, "theme": "dark"}).raise_for_status()
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base, wait_until="networkidle")
        for vid, fmt, count in [("PAg7zJbJDwc", "140", 1), ("WXcP-5NFptM", "251", 2)]:
            page.get_by_role("button", name="lumos", exact=True).filter(visible=True).click()
            field = page.get_by_role("textbox", name="Ссылка или название музыки")
            field.fill("https://www.youtube.com/watch?v=" + vid)
            field.press("Enter")
            trigger = page.locator(".track-row").first.get_by_role(
                "button", name="Выбрать качество:", exact=False
            )
            expect(trigger).to_be_visible(timeout=100000)
            trigger.click()
            radio = page.locator(f'input[type=radio][value="{fmt}"]')
            expect(radio).to_be_visible(timeout=100000)
            radio.check()
            page.screenshot(path=str(root / f"quality-{fmt}.png"))
            page.get_by_role("button", name="Выбрать", exact=True).click()
            page.get_by_role("button", name="Скачать выбранное", exact=True).click()
            expect(page.locator(".job-status.complete")).to_have_count(count, timeout=180000)
        page.screenshot(path=str(root / "downloads-complete.png"))
        jobs = client.get("/api/v1/files").json()
        report = []
        for job in jobs:
            audio = mutagen.File(job["path"])
            tags = audio.tags
            assert tags
            if job["format"]["id"] == "140":
                assert tags.get("\xa9nam") and tags.get("\xa9ART") and tags.get("covr")
            else:
                assert tags.get("title") and tags.get("artist") and tags.get("metadata_block_picture")
            result = subprocess.run(
                [
                    imageio_ffmpeg.get_ffmpeg_exe(),
                    "-nostdin",
                    "-v",
                    "error",
                    "-i",
                    job["path"],
                    "-f",
                    "null",
                    "-",
                ],
                capture_output=True,
            )
            assert result.returncode == 0, "Audio decode failed"
            report.append(
                {
                    "source_id": job["item"]["source_id"],
                    "format": job["format"]["id"],
                    "actual": job["actual"],
                    "tags_cover_decode": True,
                }
            )
        # Search regression: a channel must not turn the source into an invalid_url error.
        page.get_by_role("button", name="lumos", exact=True).filter(visible=True).click()
        page.get_by_role("textbox", name="Ссылка или название музыки").fill("saypink")
        page.get_by_role("textbox", name="Ссылка или название музыки").press("Enter")
        section = page.locator(".source-results").filter(
            has=page.get_by_role("heading", name="YouTube", exact=True)
        )
        expect(section.locator(".track-row").first).to_be_visible(timeout=100000)
        geometry = []
        for width in [1440, 768, 390, 360]:
            page.set_viewport_size({"width": width, "height": 780})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), str(width)
            page.screenshot(path=str(root / f"search-dark-{width}.png"))
            geometry.append(
                page.locator(".sidebar" if width >= 768 else ".mobile-header").evaluate(
                    "(el)=>({width:el.getBoundingClientRect().width,padding:getComputedStyle(el).padding})"
                )
            )
        client.put("/api/v1/settings", json={**settings, "theme": "light"}).raise_for_status()
        page.reload(wait_until="networkidle")
        page.screenshot(path=str(root / "home-light-360.png"))
        # Exercise real history hiding and file deletion only on these test files.
        page.get_by_role("button", name="Открыть меню", exact=True).click()
        page.get_by_role("button", name="Загрузки", exact=True).click()
        page.get_by_role("button", name="Управление загрузками", exact=True).click()
        page.get_by_role("menuitem", name="Очистить историю", exact=True).click()
        expect(page.locator(".job-row")).to_have_count(0)
        assert len(client.get("/api/v1/files").json()) == 2
        page.get_by_role("button", name="Управление загрузками", exact=True).click()
        page.once("dialog", lambda dialog: dialog.accept())
        page.get_by_role("menuitem", name="Удалить скачанные файлы", exact=True).click()
        expect(page.get_by_role("menuitem", name="Удалить скачанные файлы", exact=True)).not_to_be_visible()
        expect(page.get_by_role("heading", name="Нет загрузок", exact=True)).to_be_visible()
        # Wait for mutation using its response, rather than only menu visibility.
        page.wait_for_function("async () => (await (await fetch('/api/v1/files')).json()).length === 0")
        assert not client.get("/api/v1/files").json()
        assert all(not Path(job["path"]).exists() for job in jobs)
        assert not errors, errors
        browser.close()
    result = {
        "downloads": report,
        "browser_errors": errors,
        "geometry": geometry,
        "history_preserves_library": True,
        "confirmed_qa_files_removed": True,
    }
    (root / "report.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result))
    client.close()


if __name__ == "__main__":
    main()
