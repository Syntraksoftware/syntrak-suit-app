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
    hub.user_took_over()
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
        hub.set_recording(recording)

        async def main():
            server.on_connected()
            await settle(server)
        asyncio.run(main())
        assert ("Time Sync" in suit.sent) is synced
        hub.user_took_over()
        hub.set_connected(None)
