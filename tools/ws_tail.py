"""Watch the backend: per-second counts of each message type, the latest state, and log lines.

    .venv/bin/python tools/ws_tail.py [--url ws://127.0.0.1:8765] [--connect] [--seconds N]

--connect scans and connects to the first Syntrak suit found.
"""
import argparse
import asyncio
import json
import time
from collections import Counter

from websockets.asyncio.client import connect


async def main(url, do_connect, seconds):
    async with connect(url) as ws:
        if do_connect:
            await ws.send(json.dumps({"cmd": "scan"}))
        counts, tick, asked, start = Counter(), time.monotonic(), False, time.monotonic()
        while seconds is None or time.monotonic() - start < seconds:
            try:
                m = json.loads(await asyncio.wait_for(ws.recv(), 1.0))
            except asyncio.TimeoutError:
                m = None
            if m:
                counts[m["type"]] += 1
                if m["type"] == "state":
                    dev = m["device"] or {}
                    print(f"state: connected={m['connected']} scanning={m['scanning']} devices={len(m['devices'])} "
                          f"recording={m['recording']} fw={dev.get('fw')} battery={dev.get('battery')}")
                    if do_connect and not asked and not m["scanning"] and m["devices"] and not m["connected"]:
                        await ws.send(json.dumps({"cmd": "connect", "address": m["devices"][0]["address"]}))
                        asked = True
                elif m["type"] == "log":
                    print(f"log[{m['source']}]: {m['line']}")
            if time.monotonic() - tick >= 1.0:
                print("per second:", dict(counts))
                counts.clear()
                tick = time.monotonic()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="ws://127.0.0.1:8765")
    ap.add_argument("--connect", action="store_true")
    ap.add_argument("--seconds", type=float)
    a = ap.parse_args()
    asyncio.run(main(a.url, a.connect, a.seconds))
