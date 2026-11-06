import asyncio
import json

from backend.files.commands import list_dir_packet, remark_packet, delete_packet, parse_chunk, select_packet
from backend.files.service import Files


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
    f.download("/sdcard/x/1.bvh")
    assert sent and sent[0][0] == 0x05                     # CMD_FILE_UPLOAD request went out
    f.on_chunk(chunk(10, 0, b"HIER"))
    f.on_batch_end(4)
    f.on_chunk(chunk(10, 4, b"ARCHY!"))
    assert (tmp_path / "x" / "1.bvh").read_bytes() == b"HIERARCHY!"
    task = f.downloads()["tasks"][0]
    assert task["status"] == "completed" and task["received"] == 10 and task["total"] == 10
    assert task["remote"] == "/sdcard/x/1.bvh" and changes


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
    f.download("/sdcard/x/2.bvh")
    f.on_chunk(chunk(10, 0, b"HIER"))
    f.pause("/sdcard/x/2.bvh")
    assert f.downloads()["tasks"][0]["status"] == "paused"
    sent.clear()
    f.resume("/sdcard/x/2.bvh")
    assert f.downloads()["tasks"][0]["status"] == "downloading"
    assert sent and sent[0][-4:] == (4).to_bytes(4, "little")    # asks for the rest, from byte 4
    f.on_chunk(chunk(10, 4, b"ARCHY!"))
    assert (tmp_path / "x" / "2.bvh").read_bytes() == b"HIERARCHY!"


def test_download_again_resumes_a_half_file_instead_of_stalling(qapp, tmp_path):
    (tmp_path / "x").mkdir()
    (tmp_path / "x" / "3.bvh.downloading").write_bytes(b"HIER")      # left over from a failed try
    sent = []
    f = Files(send=sent.append, download_dir=str(tmp_path))
    f.download("/sdcard/x/3.bvh")
    assert f.downloads()["tasks"][-1]["status"] == "downloading"
    assert sent and sent[0][-4:] == (4).to_bytes(4, "little")


def test_downloading_twice_does_not_start_a_second_task(qapp, tmp_path):
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    f.download("/sdcard/x/20261106/1.bvh")
    f.on_chunk(chunk(10, 0, b"HIER"))
    f.download("/sdcard/x/20261106/1.bvh")                     # clicked again while it runs
    assert len(f.downloads()["tasks"]) == 1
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
        def download(self, path):
            raise PermissionError("read-only folder")

    async def main():
        server = Server(hub, Suit(), Boom(send=lambda p: None, download_dir=str(tmp_path)))
        await server.start(port=0)
        try:
            async with connect(f"ws://127.0.0.1:{server.port}") as ws:
                await ws.recv()
                await ws.send(json.dumps({"cmd": "download", "path": "/x/1.bvh"}))
                m = json.loads(await asyncio.wait_for(ws.recv(), 2))
                assert m["type"] == "log" and m["source"] == "warn" and "read-only folder" in m["line"]
                await ws.send(json.dumps({"cmd": "list_dir", "path": "/x"}))     # still connected
        finally:
            await server.stop()
    asyncio.run(main())
