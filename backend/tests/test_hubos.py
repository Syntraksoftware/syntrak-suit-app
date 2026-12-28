"""hub-os: CMD_RESULT, CAL_STATUS and the calibration commands (hub-os components/domain/ble_proto.h)."""
import asyncio
import json
import struct

import pytest
from websockets.asyncio.client import connect

from backend.ble.commands import cal_packet
from backend.files.service import Files
from backend.tests.test_server import recv, run


def result(cmd, status, detail=0):
    return bytes([cmd, status]) + detail.to_bytes(2, "little")


def cal(step, ms_left, online, moving, squats, res=(0, 0, 0), pods=(0, 0, 0)):
    return struct.pack("<BHHHB", step, ms_left, online, moving, squats) + bytes(res) + bytes(pods)


def test_cal_packets():
    assert cal_packet("cal_start") == b"\x0c\x00\x00"
    assert cal_packet("cal_cancel") == b"\x0d\x00\x00"
    assert cal_packet("cal_redo", 2) == b"\x0e\x01\x00\x02"
    with pytest.raises(ValueError):
        cal_packet("cal_redo", 4)


def test_ok_result_is_one_message(hub):
    assert hub.on_cmd_result(result(0x0C, 0)) == [
        {"type": "cmd_result", "cmd": 0x0C, "name": "Start calibration", "status": "ok", "detail": 0}]


def test_refusal_is_logged_and_told_in_plain_words(hub):
    out = hub.on_cmd_result(result(0x01, 1))
    assert out[0]["status"] == "busy"
    assert out[1] == {"type": "log", "source": "warn", "line": "The hub refused Start: busy"}
    assert out[2] == {"type": "notice", "tone": "bad", "text": "The hub refused Start: busy"}


def test_unsupported_is_told_once_per_connection(hub):
    first, again = hub.on_cmd_result(result(0x05, 4)), hub.on_cmd_result(result(0x05, 4))
    assert first[-1]["text"] == "The hub refused Download: not supported by this hub"
    assert [m["type"] for m in again] == ["cmd_result", "log"]
    hub.set_connected(None)
    assert hub.on_cmd_result(result(0x05, 4))[-1]["type"] == "notice"


def test_cal_status(hub):
    m = hub.on_cal_status(cal(1, 6500, 0x1FFF & ~(1 << 12), 1 << 10, 0), now=10.0)
    assert m == {"type": "cal", "step": 1, "ms_left": 6500, "online": list(range(1, 13)), "moving": [11],
                 "squats": 0, "results": [{"result": None, "pod": None}] * 3}
    done = hub.on_cal_status(cal(0, 0, 0x1FFF, 0, 3, (1, 2, 4), (0, 11, 0)), now=10.2)
    assert done["results"] == [{"result": "good", "pod": None}, {"result": "moved", "pod": 11},
                               {"result": "no_squat", "pod": None}]


def test_pod_rate_from_two_counts(hub):
    pkt = lambda ms, quat, raw: struct.pack("<I26H", ms, *[quat] * 12, 0, *[raw] * 13)      # noqa: E731
    assert hub.on_pod_rate(pkt(1000, 65530, 0)) is None         # one count is no rate
    m = hub.on_pod_rate(pkt(3000, 114, 208))                    # a packet was lost, and the count wrapped
    assert m["type"] == "pod_rate" and m["pods"]["1"] == {"hz": 60.0, "raw": 104.0}
    assert m["pods"]["13"]["hz"] == 0.0                         # silent
    assert hub.on_pod_rate(pkt(500, 10, 0)) is None             # the watch restarted
    hub.set_connected(None)
    assert hub.on_pod_rate(pkt(1500, 70, 0)) is None


def test_cal_gone_once_after_the_hub_stops_sending(hub):
    assert hub.cal_gone(5.0) is None                     # never calibrated
    hub.on_cal_status(cal(2, 100, 0, 0, 0), now=10.0)
    assert hub.cal_gone(10.5) is None
    assert hub.cal_gone(11.1) == {"type": "cal", "gone": True}
    assert hub.cal_gone(12.0) is None


def test_hub_os_from_sw_ver(hub):
    assert not hub.hub_os
    hub.set_device("HW_V0.1", "V1.2.3", "Syntrak", 50)
    assert not hub.hub_os
    assert hub.state()["device"]["battery"] == 50
    hub.set_device("HW_V0.1", "hub-os 0.3.0", "Syntrak", 0)
    assert hub.hub_os and hub.state()["device"]["battery"] is None      # 0 is "not measured", not flat
    hub.set_device("HW_V0.1", "hub-os 0.4.0", "Syntrak", 0, 3010)
    assert hub.state()["device"]["battery"] == 0 and hub.state()["device"]["battery_v"] == 3.01      # measured, and flat


def _cal_cmd(hub, fw, msg):
    """Send msg from the app to a hub running fw: what went to the suit, and what the app was told."""
    hub.set_device("HW_V0.1", fw, "Syntrak", 0)
    got = {}

    async def t(server, url, suit):
        async with connect(url) as ws:
            await recv(ws)
            await ws.send(json.dumps(msg))
            for _ in range(20):
                if suit.sent:
                    break
                await asyncio.sleep(0.01)
            got["sent"] = suit.sent
            if not suit.sent:
                got["told"] = await recv(ws)
    asyncio.run(run(t)(hub))
    return got


def test_cal_commands_go_to_hub_os(hub):
    assert _cal_cmd(hub, "hub-os 0.3.0", {"cmd": "cal_redo", "step": 3})["sent"] == [b"\x0e\x01\x00\x03"]


def test_cal_commands_are_not_sent_to_leos_firmware(hub):
    got = _cal_cmd(hub, "V1.2.3", {"cmd": "cal_start"})
    assert got["sent"] == [] and got["told"]["type"] == "notice" and got["told"]["tone"] == "bad"


def test_a_refused_upload_fails_the_download_now(qapp, tmp_path):
    f = Files(send=lambda p: None, download_dir=str(tmp_path))
    f.on_list(b'{"path":"/sdcard/x/d","items":[{"name":"1.bvh","type":"file"}]}')
    f.save("/sdcard/x/d/1")
    assert f.downloads()["tasks"][0]["status"] == "downloading"
    f.on_refused(0x03)                                   # not an upload: nothing happens
    assert f.downloads()["tasks"][0]["status"] == "downloading"
    f.on_refused(0x05)
    assert f.downloads()["tasks"][0]["status"] == "failed"
