"""A drop nobody asked for: the hub remembers the suit, the server retries, the app is told.
Plus the notices a person waits on (sync time, remark) and the clock set on connect."""
import asyncio

import backend.server as srv
from backend.server import Server


class Suit:
    """Connects only once `comes_back` is set; send_command answers `ok`."""
    def __init__(self, hub, ok=True):
        self.hub, self.ok, self.comes_back, self.tries, self.sent = hub, ok, False, [], []

    async def connect_device(self, address):
        self.tries.append(address)
        if self.comes_back:
            self.hub.set_connected(address)

    async def disconnect(self):
        self.hub.set_connected(None)

    async def start_scan(self):
        pass

    async def send_command(self, data, info):
        self.sent.append(info)
        return self.ok


def server_for(hub, suit):
    s = Server(hub, suit)
    s.sent = []
    s.broadcast = s.sent.append          # no sockets: collect what would go out
    return s


async def settle(server):
    while server._tasks:
        await asyncio.sleep(0)
        await asyncio.gather(*list(server._tasks), return_exceptions=True)


def test_unasked_drop_is_remembered_with_recording_flag(hub):
    hub.set_connected("AA")
    hub.set_device("HW", "FW", "Syntrak_G1_1001", 80)
    hub.set_recording(True)
    hub.set_connected(None)
    lost = hub.state()["lost"]
    assert lost["address"] == "AA" and lost["name"] == "Syntrak_G1_1001" and lost["recording"] is True
    hub.set_connected("AA")
    assert hub.state()["lost"] is None


def test_asked_for_disconnect_is_not_a_drop(hub):
    hub.set_connected("AA")
    hub.user_took_over(drops=True)
    hub.set_connected(None)
    assert hub.state()["lost"] is None
    hub.set_connected("BB")            # the flag doesn't leak into the next connection
    hub.set_connected(None)
    assert hub.state()["lost"]["address"] == "BB"


def test_server_retries_until_the_suit_is_back(hub, monkeypatch):
    monkeypatch.setattr(srv, "RECONNECT_S", 0)
    suit = Suit(hub)
    server = server_for(hub, suit)

    async def main():
        hub.set_connected("AA")
        hub.set_connected(None)
        server.on_dropped()
        await asyncio.sleep(0)
        for _ in range(3):              # three failed attempts, then it answers
            await asyncio.sleep(0)
        suit.comes_back = True
        await settle(server)
    asyncio.run(main())
    assert hub.state()["connected"] and hub.state()["lost"] is None
    assert set(suit.tries) == {"AA"} and len(suit.tries) >= 1
    assert any(m.get("lost") and m["lost"]["attempt"] == 1 for m in server.sent if m["type"] == "state")


def test_server_gives_up_then_try_again_starts_over(hub, monkeypatch):
    monkeypatch.setattr(srv, "RECONNECT_S", 0)
    suit = Suit(hub)
    server = server_for(hub, suit)

    async def main():
        hub.set_connected("AA")
        hub.set_connected(None)
        server.on_dropped()
        await settle(server)
        assert hub.lost["gave_up"] and len(suit.tries) == hub.lost["tries"]
        suit.comes_back = True
        server._command('{"cmd": "reconnect"}')
        await settle(server)
    asyncio.run(main())
    assert hub.state()["connected"]


def test_stop_reconnect_and_disconnect_end_the_retries(hub, monkeypatch):
    monkeypatch.setattr(srv, "RECONNECT_S", 0)
    suit = Suit(hub)
    server = server_for(hub, suit)

    async def main():
        hub.set_connected("AA")
        hub.set_connected(None)
        server.on_dropped()
        server._command('{"cmd": "stop_reconnect"}')
        await settle(server)
    asyncio.run(main())
    assert hub.state()["lost"] is None and suit.tries == []


def test_sync_time_tells_the_app(hub):
    for ok, tone in ((True, "ok"), (False, "bad")):
        server = server_for(hub, Suit(hub, ok=ok))

        async def main():
            server._command('{"cmd": "sync_time"}')
            await settle(server)
        asyncio.run(main())
        notes = [m for m in server.sent if m["type"] == "notice"]
        assert [n["tone"] for n in notes] == [tone]


def test_record_is_silent_when_it_works_and_says_so_when_it_doesnt(hub):
    for ok, n in ((True, 0), (False, 1)):
        server = server_for(hub, Suit(hub, ok=ok))

        async def main():
            server._command('{"cmd": "record", "on": true}')
            await settle(server)
        asyncio.run(main())
        assert len([m for m in server.sent if m["type"] == "notice"]) == n


def test_connect_sets_the_clock_unless_recording(hub, monkeypatch):
    monkeypatch.setattr(srv, "AUTO_SYNC_S", 0)
    for recording, synced in ((False, True), (True, False)):
        suit = Suit(hub)
        server = server_for(hub, suit)
        hub.set_connected("AA")
        hub.set_device("HW", "FW", "Syntrak_G1_1001", 80)     # the info packet says whether it's recording
        hub.set_recording(recording)

        async def main():
            server.on_connected()
            await settle(server)
        asyncio.run(main())
        assert ("Time Sync" in suit.sent) is synced
        hub.user_took_over(drops=True)
        hub.set_connected(None)


def test_scan_while_connected_keeps_a_later_drop_unasked_for(hub):
    server = server_for(hub, Suit(hub))
    hub.set_connected("AA")

    async def main():
        server._command('{"cmd": "scan"}')
        await settle(server)
    asyncio.run(main())
    hub.set_connected(None)                     # a real drop, on the slope
    assert hub.state()["lost"]["address"] == "AA"


class SlowSuit(Suit):
    """connect_device waits on `release` (Bleak can take ~10 s); records attempts started and connections made."""
    def __init__(self, hub):
        super().__init__(hub)
        self.release, self.connected = asyncio.Event(), []

    async def connect_device(self, address):
        self.tries.append(address)
        await self.release.wait()
        self.connected.append(address)
        self.hub.set_connected(address)


def test_stop_during_an_attempt_in_flight_means_no_connect_after(hub, monkeypatch):
    monkeypatch.setattr(srv, "RECONNECT_S", 0)
    for cmd in ('{"cmd": "stop_reconnect"}', '{"cmd": "disconnect"}', '{"cmd": "scan"}'):
        suit = SlowSuit(hub)
        server = server_for(hub, suit)

        async def main():
            hub.set_connected("AA")
            hub.set_connected(None)
            server.on_dropped()
            while not suit.tries:               # the attempt is in flight
                await asyncio.sleep(0)
            server._command(cmd)
            suit.release.set()
            await settle(server)
        asyncio.run(main())
        assert suit.connected == [] and not hub.state()["connected"] and hub.state()["lost"] is None, cmd


def test_manual_connect_waits_for_the_cancelled_attempt(hub, monkeypatch):
    monkeypatch.setattr(srv, "RECONNECT_S", 0)
    suit = SlowSuit(hub)
    server = server_for(hub, suit)
    running, most = 0, 0
    inner = suit.connect_device

    async def counted(address):
        nonlocal running, most
        running += 1
        most = max(most, running)
        try:
            await inner(address)
        finally:
            running -= 1
    suit.connect_device = counted

    async def main():
        hub.set_connected("AA")
        hub.set_connected(None)
        server.on_dropped()
        while not suit.tries:
            await asyncio.sleep(0)
        server._command('{"cmd": "connect", "address": "BB"}')
        for _ in range(5):
            await asyncio.sleep(0)
        suit.release.set()
        await settle(server)
    asyncio.run(main())
    assert most == 1 and suit.connected == ["BB"]


def test_two_drops_run_one_loop(hub, monkeypatch):
    monkeypatch.setattr(srv, "RECONNECT_S", 0)
    suit = SlowSuit(hub)
    server = server_for(hub, suit)

    async def main():
        hub.set_connected("AA")
        hub.set_connected(None)
        server.on_dropped()
        server.on_dropped()                     # a second drop signal while the loop runs
        server._command('{"cmd": "reconnect"}')  # and Try again while it runs
        for _ in range(5):
            await asyncio.sleep(0)
        assert len(suit.tries) == 1
        suit.release.set()
        await settle(server)
    asyncio.run(main())
    assert suit.connected == ["AA"]


def test_an_attempt_that_raises_counts_as_failed_and_the_loop_gives_up(hub, monkeypatch):
    monkeypatch.setattr(srv, "RECONNECT_S", 0)
    suit = Suit(hub)
    server = server_for(hub, suit)

    async def boom(address):
        suit.tries.append(address)
        raise OSError("Bluetooth is off")
    suit.connect_device = boom

    async def main():
        hub.set_connected("AA")
        hub.set_connected(None)
        server.on_dropped()
        await settle(server)
    asyncio.run(main())
    assert len(suit.tries) == hub.lost["tries"] and hub.lost["gave_up"]
    assert any(m["type"] == "log" and "Bluetooth is off" in m["line"] for m in server.sent)


def test_no_auto_sync_when_back_from_a_drop_mid_recording(hub, monkeypatch):
    monkeypatch.setattr(srv, "AUTO_SYNC_S", 0)
    suit = Suit(hub)
    server = server_for(hub, suit)
    hub.set_connected("AA")
    hub.set_recording(True)
    hub.set_connected(None)                     # dropped mid-run
    hub.set_connected("AA")                     # back: the info packet (recording) hasn't come yet
    hub.set_device("HW", "FW", "Syntrak_G1_1001", 80)

    async def main():
        server.on_connected()
        await settle(server)
    asyncio.run(main())
    assert "Time Sync" not in suit.sent


def test_auto_sync_waits_for_the_info_packet_and_skips_without_it(hub, monkeypatch):
    monkeypatch.setattr(srv, "AUTO_SYNC_POLL_S", 0)
    monkeypatch.setattr(srv, "AUTO_SYNC_S", 0)
    suit = Suit(hub)
    server = server_for(hub, suit)
    hub.set_connected("AA")                     # no info packet ever

    async def main():
        server.on_connected()
        await settle(server)
    asyncio.run(main())
    assert "Time Sync" not in suit.sent

    monkeypatch.setattr(srv, "AUTO_SYNC_POLL_S", 0.01)
    monkeypatch.setattr(srv, "AUTO_SYNC_S", 1.0)
    for recording, synced in ((True, False), (False, True)):
        suit = Suit(hub)
        server = server_for(hub, suit)

        async def main():
            server.on_connected()
            await asyncio.sleep(0.05)           # the info packet comes late, past the old fixed 1.5 s-style wait
            hub.set_recording(recording)
            hub.set_device("HW", "FW", "Syntrak_G1_1001", 80)
            await settle(server)
        asyncio.run(main())
        assert ("Time Sync" in suit.sent) is synced
        hub._device = None


def test_sync_time_sends_the_offset_with_daylight_saving(hub, monkeypatch):
    from types import SimpleNamespace
    sent = []
    monkeypatch.setattr(srv, "sync_time_packet", lambda ts, off: sent.append(off) or b"")
    monkeypatch.setattr(srv.time, "timezone", 0)                    # London in summer: standard offset 0,
    monkeypatch.setattr(srv.time, "localtime", lambda *a: SimpleNamespace(tm_gmtoff=3600))   # clocks +1 h
    server = server_for(hub, Suit(hub))

    async def main():
        server._command('{"cmd": "sync_time"}')
        await settle(server)
    asyncio.run(main())
    assert sent == [3600]


def test_notices_say_only_what_the_ack_means(hub, monkeypatch):
    monkeypatch.setattr(srv, "AUTO_SYNC_S", 0)
    server = server_for(hub, Suit(hub))
    hub.set_connected("AA")
    hub.set_device("HW", "FW", "Syntrak_G1_1001", 80)

    async def main():
        server._command('{"cmd": "sync_time"}')
        await settle(server)
        server.on_connected()
        await settle(server)
        server._command('{"cmd": "save_remark", "path": "/a.bin", "text": "run 1"}')
        await settle(server)

    class Files:
        async def ack(self):
            return True

        def save_remark(self, path, text):
            return self.ack()
    server.files = Files()
    asyncio.run(main())
    texts = [m["text"] for m in server.sent if m["type"] == "notice"]
    assert texts == ["Clock sent to the suit", "Sent this Mac's time to the suit", "Remark sent to the suit"]


def test_connect_pressed_twice_is_one_attempt_and_another_suit_or_disconnect_ends_it(hub):
    for second, connected, tries in (("AA", ["AA"], ["AA"]), ("BB", ["BB"], ["AA", "BB"]), (None, [], ["AA"])):
        suit = SlowSuit(hub)
        server = server_for(hub, suit)

        async def main():
            server._command('{"cmd": "connect", "address": "AA"}')
            while not suit.tries:
                await asyncio.sleep(0)
            server._command('{"cmd": "disconnect"}' if second is None else '{"cmd": "connect", "address": "%s"}' % second)
            for _ in range(5):
                await asyncio.sleep(0)
            suit.release.set()
            await settle(server)
        asyncio.run(main())
        assert (suit.connected, suit.tries) == (connected, tries), second
        hub.set_connected(None)


def test_a_stop_the_suit_never_got_is_sent_again_after_the_reconnect(hub):
    async def main():
        suit = Suit(hub, ok=False)
        s = server_for(hub, suit)
        hub.set_connected("AA")
        s._command('{"cmd": "record", "on": false}')
        await settle(s)
        assert suit.sent == ["Record"] and any(m["type"] == "notice" for m in s.sent)
        suit.ok, hub.rejoined_recording = True, True
        s.on_connected()
        await settle(s)
        assert suit.sent == ["Record", "Record"]
        s.on_connected()                                 # once it got through, never again
        await settle(s)
        assert suit.sent == ["Record", "Record"]
    asyncio.run(main())
