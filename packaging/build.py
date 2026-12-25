"""Build Syntrak Suit for this machine: a Mac .dmg, or a Windows installer. Nobody who gets it needs Python.

    .venv/bin/python packaging/build.py [version]        (Windows: .venv\\Scripts\\python packaging\\build.py)

Needs: pip install -r requirements.txt pyinstaller; npm ci in app/; Rust. The result lands in release/.
1. The Python backend is frozen into app/src-tauri/backend/. 2. Tauri puts it inside the app. 3. That copy is tried once.
Publishing is .github/workflows/release.yml: push any tag that starts with v, or press Run workflow.
"""
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP, OUT = ROOT / "app", ROOT / "release"
TAURI = APP / "src-tauri"
WIN = sys.platform == "win32"


def freeze():
    """PyInstaller, one folder. Leo's pose engine reads models/ from beside its own file."""
    build = ROOT / "build"
    subprocess.check_call([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--log-level", "WARN",
                           "--name", "syntrak-backend", "--paths", str(ROOT), "--distpath", str(build / "dist"),
                           "--workpath", str(build / "work"), "--specpath", str(build),
                           "--add-data", f"{ROOT / 'models' / 'skier_pro'}{os.pathsep}models/skier_pro",
                           str(ROOT / "backend" / "__main__.py")], cwd=ROOT)
    shutil.rmtree(TAURI / "backend", ignore_errors=True)
    shutil.copytree(build / "dist" / "syntrak-backend", TAURI / "backend", symlinks=True)


def try_backend(exe):
    """Start it as the app does: it must greet a client, then stop by itself when the app is gone."""
    from websockets.sync.client import connect
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    p = subprocess.Popen([str(exe), "--port", str(port), "--exit-with-parent"], stdin=subprocess.PIPE)
    try:
        for _ in range(120):
            assert p.poll() is None, f"the packaged backend stopped with code {p.returncode}"
            try:
                with connect(f"ws://127.0.0.1:{port}") as ws:
                    assert json.loads(ws.recv(timeout=10))["type"] == "state"
                break
            except OSError:
                time.sleep(0.5)
        else:
            raise SystemExit("the packaged backend never answered")
        p.stdin.close()
        p.wait(timeout=10)
    finally:
        p.kill()
    print("packaged backend: answers, and stops with the app", flush=True)


def main():
    version = sys.argv[1].removeprefix("v") if len(sys.argv) > 1 else json.loads((TAURI / "tauri.conf.json").read_text())["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise SystemExit(f"the version must be three numbers, like 0.2.0 (got {version})")
    freeze()
    # On a Mac "resources" would replace Qt's symlinks with copies, and the backend then crashes; "files" keeps them.
    extra = {"version": version, "bundle": {"targets": ["nsis"], "resources": {"backend/": "backend/"}} if WIN else
             {"targets": ["app", "dmg"], "macOS": {"signingIdentity": "-", "files": {"Resources/backend": "backend"}}}}
    conf = ROOT / "build" / "tauri.release.json"
    conf.write_text(json.dumps(extra))
    subprocess.check_call(["npx.cmd" if WIN else "npx", "tauri", "build", "--config", str(conf)], cwd=APP)
    built = TAURI / "target" / "release"
    try_backend(built / "backend" / "syntrak-backend.exe" if WIN else
                built / "bundle" / "macos" / "Syntrak Suit.app" / "Contents" / "Resources" / "backend" / "syntrak-backend")
    OUT.mkdir(exist_ok=True)
    found = list((built / "bundle").glob("nsis/*.exe" if WIN else "dmg/*.dmg"))
    newest = max(found, key=lambda f: f.stat().st_mtime)
    to = OUT / f"Syntrak-Suit-{version}-{'windows-setup.exe' if WIN else 'mac-' + os.uname().machine + '.dmg'}"
    shutil.copy(newest, to)
    print(f"{to}  {to.stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
