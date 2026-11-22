import argparse
import asyncio
import socket
import threading
import time
import urllib.request
import webbrowser

import uvicorn

PORT = 8765
URL = f"http://127.0.0.1:{PORT}"


def is_lumos():
    import json

    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(URL + "/api/v1/health", timeout=1) as response:
            return json.load(response).get("app") == "lumos"
    except Exception:
        return False


def open_when_ready():
    for _ in range(100):
        if is_lumos():
            webbrowser.open(URL)
            return
        time.sleep(0.1)


def main():
    parser = argparse.ArgumentParser(description="Lumos — локальная музыкальная библиотека")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if is_lumos():
        if not args.no_browser:
            webbrowser.open(URL)
        print("Lumos is already running: " + URL)
        return
    with socket.socket() as probe:
        if probe.connect_ex(("127.0.0.1", PORT)) == 0:
            raise SystemExit("Port 8765 is busy. Close the other application and try again.")
    if not args.no_browser:
        threading.Thread(target=open_when_ready, daemon=True).start()
    from .app import create_app

    # Windows Proactor event loop is required for cancellable download subprocesses.
    def proactor_loop():
        return asyncio.ProactorEventLoop()

    config = uvicorn.Config(
        create_app(),
        host="127.0.0.1",
        port=PORT,
        access_log=False,
        timeout_graceful_shutdown=3,
        loop=proactor_loop if __import__("os").name == "nt" else "auto",
    )
    uvicorn.Server(config).run()


if __name__ == "__main__":
    main()
