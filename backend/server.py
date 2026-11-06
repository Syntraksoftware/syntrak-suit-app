"""Local WebSocket transport between the backend and the app: JSON text both ways.

Out: whatever the Hub builds (state, pose, sensors, log), broadcast to every client.
In:  {"cmd": "scan" | "connect" (address) | "disconnect" | "record" (on) | "sync_time" | "debug_log" (on)
          | "list_dir" (path) | "select" (path) | "save_remark" (path, text) | "delete" (path, dir)
          | "download" (path) | "set_download_dir" (path)}.
A new client gets the current state first. A bad or unknown command is logged as a warning and
ignored; the connection stays open.
"""
import asyncio
import json
import time

from websockets.asyncio.server import broadcast, serve

import log_util
from backend.ble.commands import record_packet, sync_time_packet

# Only our own pages may connect: no Origin (ws_tail and other local tools), the app in dev, the Tauri app.
# Without this any web page open in a browser could stream the pose and send record/connect commands.
ORIGINS = [None, "http://localhost:1421", "tauri://localhost", "http://tauri.localhost"]


FILE_CMDS = {      # SD card commands: the Files service queues the packet itself
    "list_dir": lambda f, m: f.list_dir(m["path"]),
    "select": lambda f, m: f.select(m["path"]),
    "save_remark": lambda f, m: f.save_remark(m["path"], str(m["text"])),
    "delete": lambda f, m: f.delete(m["path"], bool(m["dir"])),
    "download": lambda f, m: f.download(m["path"]),
    "set_download_dir": lambda f, m: f.set_download_dir(m["path"]),
    "pause_download": lambda f, m: f.pause(m["path"]),
    "resume_download": lambda f, m: f.resume(m["path"]),
}


class Server:
    def __init__(self, hub, suit, files=None):
        self.hub, self.suit, self.files = hub, suit, files
        self.clients = set()
        self.port = None
        self._server = None
        self._tasks = set()

    async def start(self, host: str = "127.0.0.1", port: int = 8765):
        self._server = await serve(self._handle, host, port, origins=ORIGINS)
        self.port = self._server.sockets[0].getsockname()[1]

    async def stop(self):
        self._server.close()
        await self._server.wait_closed()

    def broadcast(self, msg: dict) -> None:
        broadcast(self.clients, json.dumps(msg))   # skips clients that are closing

    async def _handle(self, ws):
        self.clients.add(ws)
        try:
            await ws.send(json.dumps(self.hub.state()))
            async for raw in ws:
                self._command(raw)
        finally:
            self.clients.discard(ws)

    def _command(self, raw):
        try:
            msg = json.loads(raw)
            cmd = msg["cmd"]
            if cmd == "scan":
                job = self.suit.start_scan()
            elif cmd == "connect":
                job = self.suit.connect_device(msg["address"])
            elif cmd == "disconnect":
                job = self.suit.disconnect()
            elif cmd == "record":
                job = self.suit.send_command(record_packet(bool(msg["on"])), "Record")
            elif cmd == "sync_time":
                job = self.suit.send_command(sync_time_packet(int(time.time()), -time.timezone), "Time Sync")
            elif cmd == "debug_log":
                log_util.DEBUG_LOG = bool(msg["on"])
                return
            elif cmd in FILE_CMDS and self.files is not None:
                try:
                    FILE_CMDS[cmd](self.files, msg)
                except (ValueError, KeyError, TypeError):
                    raise
                except Exception as e:                  # e.g. a download folder we can't write to
                    self.broadcast(self.hub.log(f"{cmd} failed: {e}"))
                return
            else:
                raise ValueError(cmd)
        except (ValueError, KeyError, TypeError) as e:     # JSONDecodeError is a ValueError
            self.broadcast(self.hub.log(f"Command error, ignored: {str(raw)[:120]} ({type(e).__name__})"))
            return
        task = asyncio.ensure_future(job)
        self._tasks.add(task)                           # keep a reference until it finishes
        task.add_done_callback(self._tasks.discard)
