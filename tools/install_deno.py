"""Install the pinned official Windows x64 Deno runtime into this checkout only."""

import hashlib
import io
import platform
import urllib.request
import zipfile
from pathlib import Path

VERSION = "2.9.8"
SHA256 = "cba84b26e0df5ae7f74fc66b86a95b866872a86292ebd84fa1e959927edd93bf"
URL = f"https://github.com/denoland/deno/releases/download/v{VERSION}/deno-x86_64-pc-windows-msvc.zip"


def main():
    if platform.system() != "Windows" or platform.machine().lower() not in {"amd64", "x86_64"}:
        raise SystemExit("This helper supports Windows x64 only. Configure your own Deno path in Lumos.")
    root = Path(__file__).resolve().parents[1] / ".local" / "tools"
    root.mkdir(parents=True, exist_ok=True)
    target = root / "deno.exe"
    if (
        target.is_file()
        and (root / "deno.version").is_file()
        and (root / "deno.version").read_text().strip() == VERSION
    ):
        print("Deno is already installed locally.")
        return
    print(f"Downloading official Deno {VERSION}...")
    with urllib.request.urlopen(URL, timeout=120) as response:
        data = response.read(80 * 1024 * 1024)
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise SystemExit("Deno archive checksum mismatch. Nothing was installed.")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        payload = archive.read("deno.exe")
    temp = root / "deno.download"
    temp.write_bytes(payload)
    temp.replace(target)
    (root / "deno.version").write_text(VERSION, encoding="utf-8")
    print(f"Installed locally: {target}")


if __name__ == "__main__":
    main()
