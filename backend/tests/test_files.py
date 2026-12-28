import asyncio
import json

import pytest

from backend.files.commands import list_dir_packet, remark_packet, delete_packet, parse_chunk, select_packet
from backend.files.service import Files


def one(f):
    """The state of the newest file under way (downloads() speaks of whole recordings)."""
    t = f._mgr.tasks[-1]
    return {"status": t.status, "received": t.received_size, "total": t.total_size, "remote": t.remote_path}


def test_packets_match_pyqt_dialog():
    assert list_dir_packet("/sdcard/Syntrak_records") == b"\x03\x17\x00/sdcard/Syntrak_records"
    assert remark_packet("/a.bvh", "hi") == b"\x09\x0c\x00" + b"\x06\x00/a.bvh" + b"\x02\x00hi"
    assert remark_packet("/a.bvh", "x" * 250)[-200:] == b"x" * 200
    assert select_packet("/a.bvh") == b"\x04\x06\x00/a.bvh"
    assert delete_packet("/d", True)[0] == 0x0B
    assert delete_packet("/d.bvh", False)[0] == 0x06


def test_parse_chunk():
    payload = (10).to_bytes(4, "little") + (4).to_bytes(4, "little") + (3).to_bytes(2, "little") + b"abcZZ"
    assert parse_chunk(payload) == (10, 4, b"abc")
    assert parse_chunk(b"short") is None


def test_on_list_reads_suit_json(tmp_path):
    f = Files(send=lambda pkt: None, download_dir=str(tmp_path))
    m = f.on_list(b'{"path":"/sdcard/Syntrak_records","items":[{"name":"20261106","type":"dir"}]}')
    assert m == {"type": "files", "path": "/sdcard/Syntrak_records", "items": [{"name": "20261106", "type": "dir"}]}


def test_remark_belongs_to_last_selected(tmp_path):
    sent = []
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.select("/sdcard/x/1.bvh")
    assert sent == [select_packet("/sdcard/x/1.bvh")]
    assert f.on_remark("great run".encode()) == {"type": "remark", "path": "/sdcard/x/1.bvh", "text": "great run"}


def chunk(total, off, data):
    return total.to_bytes(4, "little") + off.to_bytes(4, "little") + len(data).to_bytes(2, "little") + data


def test_download_survives_page_switch(qapp, tmp_path):
    sent, changes = [], []
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.on_change = lambda: changes.append(1)
    f.on_list(b'{"path":"/sdcard/x","items":[{"name":"1.bvh","type":"file"}]}')
    f.save("/sdcard/x/1")
    assert sent and sent[0][0] == 0x05                     # CMD_FILE_UPLOAD request went out
    f.on_chunk(chunk(10, 0, b"HIER"))
    f.on_batch_end(4)
    f.on_chunk(chunk(10, 4, b"ARCHY!"))
    assert (tmp_path / "x" / "1.bvh").read_bytes() == b"HIERARCHY!"
    task = f.downloads()["tasks"][0]
    assert task["status"] == "completed" and task["received"] == 10 and task["total"] == 10
    assert task["remote"] == "/sdcard/x/1" and changes


def test_list_dir_command_sends_packet(hub, tmp_path):
    from backend.server import Server
    from websockets.asyncio.client import connect

    class Suit:
        async def send_command(self, data, info): pass

    sent = []
    files = Files(send=sent.append, download_dir=str(tmp_path))

    async def main():
        server = Server(hub, Suit(), files)
        await server.start(port=0)
        try:
            async with connect(f"ws://127.0.0.1:{server.port}") as ws:
                await ws.recv()
                await ws.send(json.dumps({"cmd": "list_dir", "path": "/sdcard/Syntrak_records"}))
                for _ in range(50):
                    if sent:
                        break
                    await asyncio.sleep(0.01)
        finally:
            await server.stop()
    asyncio.run(main())
    assert sent == [list_dir_packet("/sdcard/Syntrak_records")]


def test_pause_and_resume_continue_from_where_it_stopped(qapp, tmp_path):
    sent = []
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.on_list(b'{"path":"/sdcard/x","items":[{"name":"2.bvh","type":"file"}]}')
    f.save("/sdcard/x/2")
    f.on_chunk(chunk(10, 0, b"HIER"))
    f.pause("/sdcard/x/2")
    assert f.downloads()["tasks"][0]["status"] == "paused"
    sent.clear()
    f.save("/sdcard/x/2")
    assert [t["status"] for t in f.downloads()["tasks"]] == ["downloading"]
    assert sent and sent[0][-4:] == (4).to_bytes(4, "little")    # asks for the rest, from byte 4
    f.on_chunk(chunk(10, 4, b"ARCHY!"))
    assert (tmp_path / "x" / "2.bvh").read_bytes() == b"HIERARCHY!"


def test_a_half_file_from_an_earlier_run_is_not_joined_to_this_recording(qapp, tmp_path):
    (tmp_path / "x").mkdir()
    (tmp_path / "x" / "3.bvh.downloading").write_bytes(b"OLD!")      # another card's 3.bvh, cut short last week
    sent = []
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.download("/sdcard/x/3.bvh")
    assert one(f)["status"] == "downloading"
    assert sent and sent[0][-4:] == (0).to_bytes(4, "little")        # from the start
    f.on_chunk(chunk(10, 0, b"HIERARCHY!"))
    assert (tmp_path / "x" / "3.bvh").read_bytes() == b"HIERARCHY!"


def test_downloading_twice_does_not_start_a_second_task(qapp, tmp_path):
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    f.download("/sdcard/x/20261106/1.bvh")
    f.on_chunk(chunk(10, 0, b"HIER"))
    f.download("/sdcard/x/20261106/1.bvh")                     # clicked again while it runs
    assert len(f._mgr.tasks) == 1
    f.on_chunk(chunk(10, 4, b"ARCHY!"))
    assert (tmp_path / "20261106" / "1.bvh").read_bytes() == b"HIERARCHY!"


def test_same_name_in_two_day_folders_saves_two_files(qapp, tmp_path):
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    f.download("/sdcard/x/20261105/1.bvh")
    f.on_chunk(chunk(4, 0, b"AAAA"))
    f.download("/sdcard/x/20261106/1.bvh")
    f.on_chunk(chunk(4, 0, b"BBBB"))
    assert (tmp_path / "20261105" / "1.bvh").read_bytes() == b"AAAA"
    assert (tmp_path / "20261106" / "1.bvh").read_bytes() == b"BBBB"


def test_chunks_meant_for_another_file_are_dropped(qapp, tmp_path):
    """After pausing A, its in-flight chunks must not land in B (chunks carry no file name)."""
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    f.download("/sdcard/x/d/b.bvh")
    f.on_chunk(chunk(100, 40, b"a" * 10))          # A's chunk, mid-file: B hasn't started, so no total from it
    f.on_chunk(chunk(6, 0, b"BBBBBB"))              # B's own first chunk
    assert (tmp_path / "d" / "b.bvh").read_bytes() == b"BBBBBB"
    f.download("/sdcard/x/d/c.bvh")
    f.on_chunk(chunk(8, 0, b"CCCC"))
    f.on_chunk(chunk(999, 4, b"zzzz"))              # a different file's total: ignore
    f.on_chunk(chunk(8, 4, b"CCCC"))
    assert (tmp_path / "d" / "c.bvh").read_bytes() == b"CCCCCCCC"


def test_a_failing_file_command_keeps_the_connection(hub, tmp_path):
    from backend.server import Server
    from websockets.asyncio.client import connect

    class Suit:
        async def send_command(self, data, info): pass

    class Boom(Files):
        def save(self, path):
            raise PermissionError("read-only folder")

    async def main():
        server = Server(hub, Suit(), Boom(send=lambda p: None, download_dir=str(tmp_path)))
        await server.start(port=0)
        try:
            async with connect(f"ws://127.0.0.1:{server.port}") as ws:
                await ws.recv(), await ws.recv()        # the state, then the downloads
                await ws.send(json.dumps({"cmd": "save", "path": "/x/1"}))
                m = json.loads(await asyncio.wait_for(ws.recv(), 2))
                assert m["type"] == "log" and m["source"] == "warn" and "read-only folder" in m["line"]
                await ws.send(json.dumps({"cmd": "list_dir", "path": "/x"}))     # still connected
        finally:
            await server.stop()
    asyncio.run(main())


def listing(f, folder, *names):
    items = [{"name": n, "type": "file"} for n in names]
    return f.on_list(json.dumps({"path": folder, "items": items}).encode())["items"]


DAY, CAL = "/sdcard/Syntrak_records/20261222", "/sdcard/Syntrak_records/CAL"


def test_a_recording_is_one_row_and_says_if_it_is_on_the_mac(tmp_path):
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    names = ("143329.bvh", "143329.raw", "150000.raw")
    assert [(i["name"], i["type"], i["files"], i["saved"]) for i in listing(f, DAY, *names)] == [
        ("143329", "rec", ["143329.bvh", "143329.raw"], False), ("150000", "rec", ["150000.raw"], False)]
    (tmp_path / "20261222").mkdir()
    (tmp_path / "20261222" / "143329.bvh").write_text("x")
    assert not listing(f, DAY, *names)[0]["saved"]                      # half of it is not saved
    (tmp_path / "20261222" / "143329.raw").write_text("x")
    assert listing(f, DAY, *names)[0]["saved"]                          # also after the app was closed


def asked(pkt):
    n = int.from_bytes(pkt[3:5], "little")
    return pkt[5:5 + n].decode()


def test_bluetooth_save_brings_the_unlisted_files_and_the_calibration(qapp, tmp_path):
    card = {f"{DAY}/143329.des": b"Start: x\nCalibration: CAL/20261222_143237\n", f"{DAY}/143329.raw": b"RAW",
            f"{DAY}/143329.bvh": b"BVH", f"{CAL}/20261222_143237.cal": b"step", f"{CAL}/20261222_143237.raw": b"CALRAW"}
    sent = []
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.hub_os = lambda: True
    listing(f, DAY, "143329.bvh", "143329.raw")
    f.save(f"{DAY}/143329")
    told = 0
    while sent:                                                         # the watch: answer each request in turn
        data = card.get(asked(sent.pop(0)))
        if data is None:
            told += not f.on_refused(0x05, 5)                           # no such file
        else:
            f.on_chunk(chunk(len(data), 0, data))
            f.on_batch_end(len(data))                                   # comes when the next file is already asked for
    assert told == 0                                                    # a .cal it never had is nothing to report
    assert {str(p.relative_to(tmp_path)) for p in tmp_path.rglob("*") if p.is_file()} == {
        p.removeprefix("/sdcard/Syntrak_records/") for p in card}
    (t,) = f.downloads()["tasks"]
    assert t["status"] == "completed" and t["total"] == sum(map(len, card.values()))


def test_bluetooth_progress_is_of_the_whole_recording_and_never_goes_back(qapp, tmp_path):
    """It was of the file under way: 80% of the .bvh, another tab for a minute, 40% of the .imu."""
    card = {f"{DAY}/143329.des": b"Calibration: CAL/20261222_143237\n", f"{DAY}/143329.bvh": b"B" * 10,
            f"{DAY}/143329.imu": b"I" * 20, f"{DAY}/143329.raw": b"R" * 10, f"{CAL}/20261222_143237.raw": b"C" * 10}
    sent, seen, paused = [], [], False
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.hub_os = lambda: True
    listing(f, DAY, "143329.bvh", "143329.imu", "143329.raw")
    f.save(f"{DAY}/143329")
    while sent:                                                         # the watch: every file in two halves
        pkt = sent.pop(0)
        path, data, at = asked(pkt), card.get(asked(pkt)), int.from_bytes(pkt[-4:], "little")
        if data is None:
            f.on_refused(0x05, 5)
            continue
        for off in range(at, len(data), len(data) // 2):
            f.on_chunk(chunk(len(data), off, data[off:off + len(data) // 2]))
            seen.append(f.downloads()["tasks"][0]["done"])
            if path.endswith(".imu") and not paused:                    # carrying on keeps what was done
                paused = True
                f.pause(f"{DAY}/143329")
                f.save(f"{DAY}/143329")
                seen.append(f.downloads()["tasks"][0]["done"])
                break
    assert seen == sorted(seen) and seen[-1] == 1
    assert {0.125, 0.25, 0.375, 0.5, 0.75} <= set(seen)                 # four big files, a quarter each


def test_a_missing_listed_file_and_a_busy_hub_do_fail_the_save(qapp, tmp_path):
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    listing(f, DAY, "1.raw")
    f.save(f"{DAY}/1")
    assert f.on_refused(0x05, 5) is False
    assert f.downloads()["tasks"][0]["status"] == "failed"
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    f.hub_os = lambda: True
    listing(f, DAY, "2.raw")
    f.save(f"{DAY}/2")                                                  # asks for 2.des first
    assert f.on_refused(0x05, 1) is False                               # busy says nothing about the file
    assert "failed" in [t.status for t in f._mgr.tasks]


def test_one_lost_chunk_asks_again_once(qapp, tmp_path):
    sent = []
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.download("/sdcard/x/4.bvh")
    f.on_chunk(chunk(12, 0, b"HI"))
    sent.clear()
    for off in (4, 6, 8):                                               # 2 went missing, the rest was in the air
        f.on_chunk(chunk(12, off, b"xx"))
    assert len(sent) == 1 and sent[0][-4:] == (2).to_bytes(4, "little")


def test_pausing_a_recording_lets_the_next_one_go(qapp, tmp_path):
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    listing(f, DAY, "1.raw", "1.bvh", "2.raw")
    f.save(f"{DAY}/1"), f.save(f"{DAY}/2")
    f.pause(f"{DAY}/1")
    assert [t["status"] for t in f.downloads()["tasks"]] == ["paused", "downloading"]


def test_no_save_while_the_watch_records(tmp_path):
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    f.recording = lambda: True
    with pytest.raises(OSError, match="recording"):
        f.save(f"{DAY}/1")


def test_a_hub_that_ends_without_the_rest_fails_the_file_instead_of_looping(qapp, tmp_path):
    sent = []
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.download("/sdcard/x/5.bvh")
    f.on_chunk(chunk(100, 0, b"HI"))
    for _ in range(50):
        f.on_batch_end(100)
    assert one(f)["status"] == "failed" and len(sent) < 15
