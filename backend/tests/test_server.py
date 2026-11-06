import asyncio
import json

from backend.ble.commands import record_packet
from backend.server import Server
from websockets.asyncio.client import connect


class FakeSuit:
    def __init__(self):
        self.sent, self.calls = [], []

    async def start_scan(self):
        self.calls.append("scan")

    async def connect_device(self, address):
        self.calls.append(("connect", address))

    async def disconnect(self):
        self.calls.append("disconnect")

    async def send_command(self, data, info):
        self.sent.append(data)


async def recv(ws):
    return json.loads(await asyncio.wait_for(ws.recv(), 2))


def run(test):
    """Start a Server on a free port with the hub fixture and a FakeSuit, run test(server, url, suit)."""
    async def main(hub):
        suit = FakeSuit()
        server = Server(hub, suit)
        await server.start(port=0)
        try:
            await test(server, f"ws://127.0.0.1:{server.port}", suit)
        finally:
            await server.stop()
    return main


def test_new_client_gets_state_first(hub):
    async def t(server, url, suit):
        async with connect(url) as ws:
            assert (await recv(ws))["type"] == "state"
    asyncio.run(run(t)(hub))


def test_record_command_sends_packet(hub):
    async def t(server, url, suit):
        async with connect(url) as ws:
            await recv(ws)
            await ws.send(json.dumps({"cmd": "record", "on": True}))
            for _ in range(50):
                if suit.sent:
                    break
                await asyncio.sleep(0.01)
            assert suit.sent == [record_packet(True)]
    asyncio.run(run(t)(hub))


def test_broadcast_reaches_two_clients_and_survives_one_closing(hub):
    async def t(server, url, suit):
        async with connect(url) as a, connect(url) as b:
            await recv(a), await recv(b)
            server.broadcast({"type": "pose", "n": 1})
            assert (await recv(a))["type"] == "pose" and (await recv(b))["type"] == "pose"
            await a.close()
            await asyncio.sleep(0.05)
            server.broadcast({"type": "pose", "n": 2})
            assert (await recv(b))["n"] == 2
    asyncio.run(run(t)(hub))


def test_bad_json_and_unknown_command_are_ignored(hub):
    async def t(server, url, suit):
        async with connect(url) as ws:
            await recv(ws)
            await ws.send("not json")
            await ws.send(json.dumps({"cmd": "fly"}))
            for _ in range(2):
                m = await recv(ws)
                assert m["type"] == "log" and m["source"] == "warn"
            await ws.send(json.dumps({"cmd": "scan"}))
            for _ in range(50):
                if "scan" in suit.calls:
                    break
                await asyncio.sleep(0.01)
            assert "scan" in suit.calls
    asyncio.run(run(t)(hub))
