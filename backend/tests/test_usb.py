"""The watch on a USB cable, played by a thread on a pseudo terminal (Mac and Linux)."""
import asyncio
import os
import sys
import threading
import zlib

import pytest

if sys.platform == "win32":
    pytest.skip("needs a pseudo terminal", allow_module_level=True)
import pty
import tty

from backend.files import usb
from backend.files.service import ROOT, Files

RAW = bytes(range(256)) * 40
CARD = {f"{ROOT}/20261222/143329.raw": RAW, f"{ROOT}/20261222/143329.imu": b"imu",
        f"{ROOT}/20261222/143329.des": b"Calibration: CAL/20261222_143237\n", f"{ROOT}/20261222/150000.raw": b"other",
        f"{ROOT}/CAL/20261222_143237.cal": b"cal", f"{ROOT}/CAL/20261122_000000.cal": b"old"}


class Watch:
    def __init__(self, damage=0, silent=False, hexed=False):
        self.master, slave = pty.openpty()
        tty.setraw(slave)
        self.location, self._slave = os.ttyname(slave), slave
        self.damage, self.silent, self.hexed, self.gets = damage, silent, hexed, []
        threading.Thread(target=self.run, daemon=True).start()

    def say(self, text):
        self.put(text.encode() + b"\n")

    def put(self, data):
        while data:
            data = data[os.write(self.master, data[:512]):]

    def run(self):
        buf = b""
        while True:
            try:
                buf += os.read(self.master, 512)
            except OSError:
                return
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                if not self.silent:
                    self.answer(*line.decode().split(" ", 1))

    def answer(self, cmd, path):
        self.say("I (1234) hub: a log line in between")
        if cmd == "ls":
            under = {p[len(path) + 1:].split("/")[0]: p for p in CARD if p.startswith(path + "/")}
            if not under:
                return self.say("#ERR " + path)
            for name, p in under.items():
                self.say(f"#E d 0 {name}" if p != f"{path}/{name}" else f"#E f {len(CARD[p])} {name}")
        else:
            self.gets.append(path)
            data = CARD[path]
            if not self.hexed:
                hit = self.damage and len(data) > 240
                self.damage -= bool(hit)
                self.say(f"#BIN {len(data)}")
                self.put(data[:-1] + bytes([data[-1] ^ 1]) if hit else data)
                return self.say(f"\n#END {zlib.crc32(data):08x}")
            self.say(f"#FILE {len(data)}")
            for i in range(0, len(data), 240):
                if self.damage and i == 240:
                    self.damage -= 1
                    continue                    # a line went missing
                self.say("#D " + data[i:i + 240].hex())
        self.say("#END")


async def until(done):
    for _ in range(400):
        if done():
            return
        await asyncio.sleep(0.02)
    raise AssertionError("never happened")


def files(watch, tmp_path, sent=None):
    f = Files(send=(sent if sent is not None else []).append, download_dir=str(tmp_path), find_port=lambda: watch.location)
    f.check_usb()
    return f


@pytest.mark.parametrize("hexed", (False, True), ids=("bytes", "hex: hub-os 9db569c and older"))
def test_a_whole_recording_over_the_cable(qapp, tmp_path, hexed):
    watch, seen = Watch(damage=1, hexed=hexed), []

    async def main():
        f, got = files(watch, tmp_path), []
        f._progress = lambda tell: seen.append(f.downloads()["tasks"][0])        # every step, not five a second
        f.on_listed = got.append
        f.list_dir(f"{ROOT}/20261222")
        await until(lambda: got)
        rec = next(i for i in got[0]["items"] if i["name"] == "143329")
        assert rec["files"] == ["143329.des", "143329.imu", "143329.raw"] and not rec["saved"]
        assert rec["size"] == sum(len(CARD[f"{ROOT}/20261222/{n}"]) for n in rec["files"])
        f.save(f"{ROOT}/20261222/143329")
        await until(lambda: f.downloads()["tasks"][0]["status"] in ("completed", "failed"))
        return f.downloads()
    d = asyncio.run(main())
    assert d["usb"] and d["tasks"][0]["status"] == "completed" and d["tasks"][0]["received"] == d["tasks"][0]["total"]
    done = [t["done"] for t in seen if t["total"]]
    assert done == sorted(done) and len({t["total"] for t in seen if t["total"]}) == 1      # damaged file, calibration: no step back
    assert (tmp_path / "20261222" / "143329.raw").read_bytes() == RAW           # asked again after the damaged one
    assert {str(p.relative_to(tmp_path)) for p in tmp_path.rglob("*") if p.is_file()} == {
        "20261222/143329.raw", "20261222/143329.imu", "20261222/143329.des", "CAL/20261222_143237.cal"}


def test_a_cable_save_tells_the_solver_once_all_of_it_is_here(qapp, tmp_path):
    watch, saved = Watch(), []

    async def main():
        f = files(watch, tmp_path)
        f.on_saved = lambda path: saved.append((path, (tmp_path / "CAL" / "20261222_143237.cal").exists()))
        f.save(f"{ROOT}/20261222/143329")
        await until(lambda: f.downloads()["tasks"][0]["status"] in ("completed", "failed"))
    asyncio.run(main())
    assert saved == [(f"{ROOT}/20261222/143329", True)]


def test_a_file_that_stays_damaged_fails_and_leaves_nothing(qapp, tmp_path):
    watch = Watch(damage=99)

    async def main():
        f, said = files(watch, tmp_path), []
        f.on_problem = said.append
        f.save(f"{ROOT}/20261222/143329")
        await until(lambda: f.downloads()["tasks"][0]["status"] == "failed")
        return said
    assert "damaged" in asyncio.run(main())[0]
    assert not list(tmp_path.rglob("143329.raw*"))


def test_something_else_on_the_cable_falls_back_to_bluetooth(qapp, tmp_path, monkeypatch):
    watch, sent = Watch(silent=True), []
    monkeypatch.setattr(usb.UsbCard.__init__, "__defaults__", (0.3,))

    async def main():
        f = files(watch, tmp_path, sent)
        assert f.usb
        f.list_dir(ROOT)
        await until(lambda: sent)
        assert not f.usb                        # left alone from now on
        f.list_dir(ROOT)
        assert len(sent) == 2
    asyncio.run(main())
