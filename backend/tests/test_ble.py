import pytest

from backend.ble.commands import record_packet, sync_time_packet
from backend.ble.sensors import SensorData


def test_record_packets():
    assert record_packet(True) == b"\x01\x00\x00"
    assert record_packet(False) == b"\x02\x00\x00"


def test_sync_time_packet():
    assert sync_time_packet(1793961398, 28800) == (
        bytes([0x07]) + (8).to_bytes(2, "little") + (1793961398).to_bytes(4, "little") + (28800).to_bytes(4, "little", signed=True))
    assert sync_time_packet(1793961398, -18000)[-4:] == (-18000).to_bytes(4, "little", signed=True)


def test_status_bits_from_the_suit():       # 0x11 / 0x13 are what the suit sends today
    s = SensorData(10)
    s.update(0.06, -0.67, 0.05, -0.74, 0x11)
    assert s.is_running and s.is_stationary and not s.is_cal_valid and s.is_fresh


def test_old_firmware_packet_has_no_frame_cnt(qapp):
    """166-byte angle payload (old firmware): no frame counter, so no frame_cnt key at all."""
    from backend.ble.manager import BleManager
    m, got = BleManager(), []
    m.sig_angle_data.connect(got.append)
    payload = bytes(166)
    pkt = bytes([0x01]) + len(payload).to_bytes(2, "little") + payload
    m._on_notify_real(None, bytes([0x03]) + len(pkt).to_bytes(2, "little") + (0).to_bytes(2, "little") + pkt)
    assert got and "frame_cnt" not in got[0]


def test_battery_volts_only_from_a_watch_that_sends_them(qapp):
    from backend.ble.manager import BleManager
    m, got = BleManager(), []
    m.sig_device_info.connect(lambda *a: got.append(a[3:]))
    old = b"HW".ljust(32, b"\0") + b"hub-os 81d337f".ljust(32, b"\0") + b"Suit".ljust(64, b"\0") + bytes([0, 0, 1])
    new = old[:-3] + bytes([83, 0, 1]) + (3912).to_bytes(2, "little")
    for payload in (old, new):
        pkt = bytes([0x00]) + (136).to_bytes(2, "little") + payload      # the old one says 136 too, and sends 134
        m._on_notify_real(None, bytes([0x03]) + len(pkt).to_bytes(2, "little") + bytes(2) + pkt)
    assert got == [(0, 0), (83, 3912)]


def test_commands_never_overlap_on_the_link(qapp):
    """bleak on a Mac keeps one pending write per characteristic: a second one before the first ends loses it."""
    import asyncio
    from backend.ble.manager import BleManager

    class Client:
        is_connected, busy, sent = True, False, 0

        async def write_gatt_char(self, *a, **k):
            assert not self.busy
            self.busy = True
            await asyncio.sleep(0.01)
            self.busy, self.sent = False, self.sent + 1

    async def go():
        m = BleManager()
        m.client = Client()
        assert await asyncio.gather(*(m.send_command(b"x", "Calibration") for _ in range(3))) == [True] * 3
        assert m.client.sent == 3
    asyncio.run(go())


def test_a_cancelled_connect_leaves_no_half_open_link(qapp, monkeypatch):
    """Stop trying / Disconnect cancel a reconnect attempt in flight: the half-made link is closed, no drop reported."""
    import asyncio
    import backend.ble.manager as mgr

    class Client:
        def __init__(self, address, disconnected_callback):
            self.cb, self.is_connected, self.services = disconnected_callback, False, []
            self.gate = asyncio.Event()

        async def connect(self):
            self.is_connected = True
            await self.gate.wait()              # Bleak still working when the person says stop

        async def disconnect(self):
            self.is_connected = False
            self.cb(self)
    made = []
    monkeypatch.setattr(mgr, "BleakClient", lambda *a, **k: made.append(Client(*a, **k)) or made[-1])
    ble = mgr.BleManager()
    drops = []
    ble.sig_disconnected.connect(lambda: drops.append(1))

    async def main():
        task = asyncio.ensure_future(ble.connect_device("AA"))
        while not made or not made[0].is_connected:
            await asyncio.sleep(0)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    asyncio.run(main())
    assert not made[0].is_connected and ble.client is None and drops == []


def _connect(monkeypatch, refuse=(), drop=False):
    """Connect to a suit whose channels in `refuse` do not open; what the app is told, in order."""
    import asyncio
    import backend.ble.manager as mgr
    said = []

    class Client:
        def __init__(self, address, disconnected_callback):
            self.cb, self.is_connected, self.services = disconnected_callback, False, []

        async def connect(self):
            self.is_connected = True

        async def start_notify(self, uuid, cb):
            if uuid in refuse:
                raise OSError("notify refused")
            if drop:
                await self.disconnect()

        async def disconnect(self):
            self.is_connected = False
            self.cb(self)
    monkeypatch.setattr(mgr, "BleakClient", Client)
    ble = mgr.BleManager()
    ble.sig_connected.connect(lambda a: said.append(("connected", a)))
    ble.sig_disconnected.connect(lambda: said.append("dropped"))
    ble.sig_log.connect(said.append)
    return ble, asyncio.run(ble.connect_device("AA")), said


@pytest.mark.parametrize("which", ["NOTIFY_REAL_UUID", "NOTIFY_IMU_UUID"])
def test_a_link_without_its_data_is_not_connected(qapp, monkeypatch, which):
    import backend.ble.manager as mgr
    ble, ok, said = _connect(monkeypatch, refuse=[getattr(mgr, which)])
    assert ok is False and not ble.is_connected() and ("connected", "AA") not in said and "dropped" not in said
    assert any("did not open (notify refused)" in str(s) for s in said)


def test_a_link_lost_while_its_channels_open_is_not_connected(qapp, monkeypatch):
    _, ok, said = _connect(monkeypatch, drop=True)
    assert ok is False and ("connected", "AA") not in said


def test_a_drop_names_the_suit_and_is_logged_before_the_state_goes(qapp, monkeypatch):
    ble, ok, said = _connect(monkeypatch)
    assert ok is True and ("connected", "AA") in said
    ble._on_ble_disconnected(ble.client)
    assert said[-2:] == ["BLE disconnected unexpectedly: AA", "dropped"]


def test_a_write_the_watch_never_answers_reopens_the_link(qapp, monkeypatch):
    """2026-12-28: one lost answer held every later Stop for 30 s. The link is cut at WRITE_S and those waiting fail at once."""
    import asyncio
    import backend.ble.manager as mgr
    monkeypatch.setattr(mgr, "WRITE_S", 0.02)
    ble, drops = mgr.BleManager(), []
    ble.sig_disconnected.connect(lambda: drops.append(1))

    class Client:
        is_connected, writes = True, 0

        async def write_gatt_char(self, *a, **k):
            self.writes += 1
            await asyncio.Event().wait()

        async def disconnect(self):
            self.is_connected = False
            ble._on_ble_disconnected(self)

    async def go():
        ble.client = c = Client()
        done = await asyncio.wait_for(asyncio.gather(*(ble.send_command(b"x", n) for n in ("Calibration", "Record", "Record"))), 1)
        assert done == [False] * 3 and c.writes == 1 and drops == [1]
    asyncio.run(go())
