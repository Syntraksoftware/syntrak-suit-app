import asyncio

from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus


def test_guard_reports_instead_of_raising():
    from backend.__main__ import guard
    reports = []

    def boom(x):
        raise ValueError("bad packet")

    slot = guard(boom, "pose", reports.append)
    slot(1)                                            # must not raise into Qt
    assert reports == ["pose failed: ValueError: bad packet"]


def test_foreign_web_page_cannot_connect(hub):
    from backend.server import Server

    class Suit:
        pass

    async def main():
        server = Server(hub, Suit())
        await server.start(port=0)
        url = f"ws://127.0.0.1:{server.port}"
        try:
            async with connect(url) as ws:                         # no Origin: tools like ws_tail
                assert '"state"' in await ws.recv()
            async with connect(url, origin="http://localhost:1421") as ws:   # the app in dev
                assert '"state"' in await ws.recv()
            try:
                async with connect(url, origin="https://evil.example"):
                    raise AssertionError("foreign origin was accepted")
            except InvalidStatus as e:
                assert e.response.status_code == 403
        finally:
            await server.stop()
    asyncio.run(main())
