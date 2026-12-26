import asyncio
import json

import pytest

from backend.logbook import SHOWN, Logbook
from backend.server import Server
from websockets.asyncio.client import connect


def test_a_session_survives_the_app_and_keeps_every_line(tmp_path):
    book = Logbook(tmp_path / "logs")
    assert book.sessions()["items"] == []                       # nothing logged, no file
    for i in range(SHOWN + 500):
        book.write("suit", f"line {i}")
    book.write("warn", "Couldn't connect:\ntimeout")
    book.write("debug", "Char UUID: 2011")
    name = book.name

    later = Logbook(tmp_path / "logs")                          # the app opened again
    s = later.sessions()
    assert [i["name"] for i in s["items"]] == [name] and s["current"] is None
    h = later.read(name)
    assert h["total"] == SHOWN + 502 and h["errors"] == 1 and len(h["lines"]) == SHOWN and h["cut"] == 501
    assert h["lines"][-1]["line"] == "Couldn't connect: timeout"    # one line each; debug only under Debug
    assert [r["line"] for r in later.read(name, q="LINE 7")["lines"]][:2] == ["line 7", "line 70"]     # past the newest rows too
    assert [r["line"] for r in later.read(name, "debug")["lines"]] == ["Char UUID: 2011"]


def test_repeats_fold(tmp_path):
    book = Logbook(tmp_path)
    for _ in range(3):
        book.write("firmware", "[FW] tick")
    (row,) = book.read(book.name)["lines"]
    assert row["n"] == 3 and row["at"] > 1.7e12                 # ms, as the live log


@pytest.mark.parametrize("name", ["../secret.txt", "/etc/hosts", "nope.txt"])
def test_only_its_own_files_open(tmp_path, name):
    (tmp_path / "secret.txt").write_text("2026-12-26 13:01:53 [suit] no")
    with pytest.raises(ValueError):
        Logbook(tmp_path / "logs").read(name)


async def _reply(ws, kind):
    while (m := json.loads(await asyncio.wait_for(ws.recv(), 2)))["type"] != kind:
        pass
    return m


def test_the_server_saves_what_it_broadcasts_and_reads_it_back(hub, tmp_path):
    async def main():
        server = Server(hub, None, logbook=Logbook(tmp_path))
        await server.start(port=0)
        try:
            server.broadcast(hub.log("before the app was open"))
            async with connect(f"ws://127.0.0.1:{server.port}") as ws:
                await ws.send(json.dumps({"cmd": "log_list"}))
                name = (await _reply(ws, "log_sessions"))["current"]
                await ws.send(json.dumps({"cmd": "log_read", "name": name, "source": "all", "q": ""}))
                assert [r["line"] for r in (await _reply(ws, "log_history"))["lines"]] == ["before the app was open"]
        finally:
            await server.stop()
    asyncio.run(main())


def test_a_folder_that_cannot_be_written_is_said_once(hub, tmp_path):
    (tmp_path / "file").write_text("")
    server = Server(hub, None, logbook=Logbook(tmp_path / "file" / "logs"))
    said = []
    real, hub.log = hub.log, lambda line: said.append(line) or real(line)
    server.broadcast(real("one"))
    server.broadcast(real("two"))
    assert len(said) == 1 and "can't be saved" in said[0]


def test_the_detail_is_saved_beside_the_line_and_never_searched(tmp_path):
    book, detail = Logbook(tmp_path), {"pods": [7], "trace": f"a\nb{chr(0x2028)}c"}     # 0x2028 also ends a line
    book.write("suit", "Lost\tthe link", detail)
    book.write("suit", "plain")
    a, b = book.read(book.name)["lines"]
    assert a["line"] == "Lost the link" and a["detail"] == detail and b["detail"] is None
    assert book.read(book.name, q="pods")["lines"] == []
