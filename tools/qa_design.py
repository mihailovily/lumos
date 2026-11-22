"""Render reference-sized UI screens using recorded real provider metadata, never user secrets."""

import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:8766"
ROOT = Path(__file__).resolve().parents[1] / ".local" / "qa" / "redesign"


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    album = json.loads((ROOT / "album-data.json").read_text(encoding="utf-8"))
    playlist = json.loads((ROOT / "playlist-data.json").read_text(encoding="utf-8"))
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        context = browser.new_context(
            viewport={"width": 1536, "height": 875}, color_scheme="dark", device_scale_factor=1
        )
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))

        def resolve(route):
            payload = route.request.post_data_json
            data = playlist if "/playlist/" in payload.get("url", "") else album
            route.fulfill(content_type="application/json", body=json.dumps(data))

        page.route("**/api/v1/resolve", resolve)
        page.goto(BASE, wait_until="networkidle")

        def open_collection(kind):
            page.goto(BASE, wait_until="networkidle")
            value = (
                "https://music.apple.com/us/playlist/name/pl.test"
                if kind == "playlist"
                else "https://music.apple.com/us/album/name/251499221"
            )
            page.get_by_role("textbox", name="Ссылка или название музыки").fill(value)
            page.get_by_role("textbox", name="Ссылка или название музыки").press("Enter")
            expect(page.locator(".collection-hero")).to_be_visible()
            page.locator(".collection-hero img").evaluate("(image)=>image.decode()")

        open_collection("album")
        page.screenshot(path=str(ROOT / "album-desktop.png"), full_page=False)
        print(
            "ALBUM_GEOMETRY",
            page.locator(".collection-hero>.artwork").evaluate(
                "(el)=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}}"
            ),
        )
        page.locator(".track-row").first.get_by_role("button", name="Действия:", exact=False).click()
        expect(page.get_by_role("menuitem", name="Выбрать качество", exact=True)).to_be_visible()
        page.screenshot(path=str(ROOT / "track-menu-desktop.png"))
        page.keyboard.press("Escape")
        page.get_by_role("heading", name=album["title"], exact=True).click()
        for width in [360, 390, 768, 1440]:
            page.set_viewport_size({"width": width, "height": 780})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (
                f"Album overflow: {width}"
            )
            if width == 360:
                page.screenshot(path=str(ROOT / "album-mobile-360.png"), full_page=True)
        page.set_viewport_size({"width": 1536, "height": 875})
        open_collection("playlist")
        page.screenshot(path=str(ROOT / "playlist-desktop.png"))
        for width in [360, 390, 768, 1440]:
            page.set_viewport_size({"width": width, "height": 780})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (
                f"Playlist overflow: {width}"
            )
            if width == 390:
                page.screenshot(path=str(ROOT / "playlist-mobile-390.png"), full_page=True)
        page.set_viewport_size({"width": 360, "height": 780})
        page.goto(BASE, wait_until="networkidle")
        page.get_by_role("button", name="Открыть меню", exact=True).click()
        page.screenshot(path=str(ROOT / "mobile-navigation.png"))
        page.keyboard.press("Escape")
        page.set_viewport_size({"width": 1536, "height": 875})
        page.goto(BASE, wait_until="networkidle")
        page.get_by_role("textbox", name="Ссылка или название музыки").fill("Arctic Monkeys")
        page.get_by_role("textbox", name="Ссылка или название музыки").press("Enter")
        expect(page.locator(".source-results")).to_have_count(3, timeout=60000)
        page.locator(".source-results").filter(
            has=page.get_by_role("heading", name="Apple Music", exact=True)
        ).locator(".track-row").first.wait_for(timeout=60000)
        page.screenshot(path=str(ROOT / "search-results-desktop.png"))
        assert not errors, errors
        print("VISUAL_BROWSER_ERRORS", errors)
        browser.close()


if __name__ == "__main__":
    main()
