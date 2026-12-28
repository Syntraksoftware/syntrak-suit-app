"""Local WebSocket transport between the backend and the app: JSON text both ways.

Out: whatever the Hub builds (state, pose, sensors, log), broadcast to every client.
In:  {"cmd": "scan" | "connect" (address) | "disconnect" | "record" (on) | "sync_time" | "debug_log" (on)
          | "list_dir" (path) | "select" (path) | "save_remark" (path, text) | "delete" (path, dir)
          | "save" (path: folder/stem of a recording, also carries on one that stopped) | "pause_download" (path)
          | "reveal" (path) | "set_download_dir" (path) | "reconnect" | "stop_reconnect"
          | "solve" (path: day/stem) | "reveal_solved" (path) | "set_solver_dir" (path), our solver (files/solver.py)
          | "cal_start" | "cal_cancel" | "cal_redo" (step 1..3), hub-os only
          | "live_capture" (pose: "tpose" | "armsdown" | "squat"), our own calibration for the live_pose stream
          | "log_list" | "log_read" (name, source, q), past sessions' logs (logbook.py)}.
A new client gets the current state first. A bad or unknown command is logged as a warning and
ignored; the connection stays open. Commands a person waits on (sync time, save remark, a failed
record) answer with {"type": "notice", "tone": "ok" | "bad", "text"} for the app's toast.
A drop nobody asked for starts reconnect(): RECONNECT_TRIES attempts, RECONNECT_S apart.
"""
import asyncio
import inspect
import json
import time

from websockets.asyncio.server import broadcast, serve

import log_util
from backend.ble.commands import CAL_CMDS, cal_packet, record_packet, sync_time_packet
from backend.hub import RECONNECT_S

AUTO_SYNC_S = 5.0   # after connecting, wait up to this long for the suit's info packet (it says whether it's recording)
AUTO_SYNC_POLL_S = 0.1


def notice(tone: str, text: str) -> dict:
    return {"type": "notice", "tone": tone, "text": text}

# Only our own pages may connect: no Origin (ws_tail and other local tools), the app in dev, the Tauri app.
# Without this any web page open in a browser could stream the pose and send record/connect commands.
ORIGINS = [None, "http://localhost:1421", "tauri://localhost", "http://tauri.localhost"]


FILE_CMDS = {      # SD card commands: the Files service queues the packet itself
    "list_dir": lambda f, m: f.list_dir(m["path"], bool(m.get("retry"))),
    "select": lambda f, m: f.select(m["path"]),
    "save_remark": lambda f, m: f.save_remark(m["path"], str(m["text"])),
    "delete": lambda f, m: f.delete(m["path"], bool(m["dir"])),
    "save": lambda f, m: f.save(m["path"]),
    "reveal": lambda f, m: f.reveal(m["path"]),
    "set_download_dir": lambda f, m: f.set_download_dir(m["path"]),
    "pause_download": lambda f, m: f.pause(m["path"]),
}
SOLVE_CMDS = {
    "solve": lambda s, m: s.solve(m["path"]),
    "reveal_solved": lambda s, m: s.reveal(m["path"]),
    "set_solver_dir": lambda s, m: s.set_folder(m["path"]),
}


class Server:
    def __init__(self, hub, suit, files=None, logbook=None, solver=None):
        self.hub, self.suit, self.files, self.logbook, self.solver = hub, suit, files, logbook, solver
        self.clients = set()
        self.port = None
        self._server = None
        self._tasks = set()
        self._reconnecting = None   # the one reconnect loop, so stopping it also stops an attempt in flight
        self._connecting = (None, None)   # the person's own connect: address, task
        self._stop_again = False    # Stop was pressed and never reached the suit: sent again once the link is back
        self._auto_sync = None      # the clock set after a connect, dropped if the link goes first

    async def start(self, host: str = "127.0.0.1", port: int = 8765):
        self._server = await serve(self._handle, host, port, origins=ORIGINS)
        self.port = self._server.sockets[0].getsockname()[1]

    async def stop(self):
        self._server.close()
        await self._server.wait_closed()

    def broadcast(self, msg: dict) -> None:
        if self.logbook and msg["type"] == "log":
            try:
                self.logbook.write(msg["source"], msg["line"], msg.get("detail"))
            except OSError as e:                        # say so once and carry on: the live log still works
                self.logbook = None
                self.broadcast(self.hub.log(f"The log can't be saved, error: {e}"))
        broadcast(self.clients, json.dumps(msg))   # skips clients that are closing

    async def _handle(self, ws):
        self.clients.add(ws)
        try:
            await ws.send(json.dumps(self.hub.state()))
            if self.files is not None:
                await ws.send(json.dumps(self.files.downloads()))   # saves under way, the folder, the USB cable
            if self.solver is not None:
                await ws.send(json.dumps(self.solver.message()))
            async for raw in ws:
                self._command(raw)
        finally:
            self.clients.discard(ws)

    def _command(self, raw):
        try:
            msg = json.loads(raw)
            cmd = msg["cmd"]
            if cmd in ("scan", "connect", "disconnect"):
                address = msg["address"] if cmd == "connect" else None
                going, attempt = self._connecting
                under_way = attempt is not None and not attempt.done()
                if under_way and address == going:      # pressed again: a second attempt would only fail
                    return
                # stop any reconnecting; Disconnect or Connect ends the current link, so that drop is asked for
                self.hub.user_took_over(drops=cmd != "scan")
                self.broadcast(self.hub.state())
                stopping = [self._stop_reconnecting()]
                if under_way and cmd != "scan":         # another suit, or Disconnect: drop this attempt first
                    attempt.cancel()
                    stopping.append(attempt)
            if cmd == "scan":
                job = self._after(stopping, self.suit.start_scan)
            elif cmd == "connect":
                job = self._told(self._after(stopping, lambda: self.suit.connect_device(address)),
                                 fail="Couldn't connect to the suit. The Log says why")
            elif cmd == "disconnect":
                job = self._after(stopping, self.suit.disconnect)
            elif cmd == "record":
                on = bool(msg["on"])
                self._stop_again = False
                job = self._told(self.suit.send_command(record_packet(on), "Record"),
                                 fail="Couldn't start recording: the suit didn't answer") if on else self._stop_recording()
            elif cmd in CAL_CMDS:
                packet = cal_packet(cmd, int(msg["step"]) if cmd == "cal_redo" else 0)
                if not self.hub.hub_os:                 # Leo's firmware: calibration runs on the watch
                    self.broadcast(notice("bad", "This hub calibrates on the watch, not from the app"))
                    return
                job = self._told(self.suit.send_command(packet, "Calibration"), fail="Couldn't reach the hub: calibration command not sent")
            elif cmd == "sync_time":
                job = self.sync_time()
            elif cmd == "reconnect":
                if self.hub.lost is None or self._retrying():
                    return
                self.hub.retry()
                self._start_reconnecting()
                return
            elif cmd == "stop_reconnect":
                self.hub.user_took_over()
                self.broadcast(self.hub.state())
                self._stop_reconnecting()
                return
            elif cmd == "live_capture":
                self.hub.live.capture(msg["pose"], time.monotonic())
                return
            elif cmd in ("log_list", "log_read") and self.logbook is not None:
                try:
                    self.broadcast(self.logbook.sessions() if cmd == "log_list" else
                                   self.logbook.read(msg["name"], msg.get("source", "all"), str(msg.get("q", ""))))
                except OSError as e:
                    self.broadcast(notice("bad", f"Couldn't read the saved logs: {e}"))
                return
            elif cmd == "debug_log":
                log_util.DEBUG_LOG = bool(msg["on"])
                return
            elif cmd in FILE_CMDS and self.files is not None or cmd in SOLVE_CMDS and self.solver is not None:
                try:
                    sent = FILE_CMDS[cmd](self.files, msg) if cmd in FILE_CMDS else SOLVE_CMDS[cmd](self.solver, msg)
                except (ValueError, KeyError, TypeError):
                    raise
                except Exception as e:                  # e.g. a download folder we can't write to
                    self.broadcast(self.hub.log(f"{cmd} failed: {e}"))
                    self.broadcast(notice("bad", f"That didn't work: {e}"))
                    return
                if cmd != "save_remark" or not inspect.isawaitable(sent):
                    return
                job = self._told(sent, ok="Remark sent to the suit", fail="Couldn't save the remark: the suit didn't answer")
            else:
                raise ValueError(cmd)
        except (ValueError, KeyError, TypeError) as e:     # JSONDecodeError is a ValueError
            self.broadcast(self.hub.log(f"Command error, ignored: {str(raw)[:120]} ({type(e).__name__})"))
            return
        task = self._spawn(job)
        if cmd == "connect":
            self._connecting = (address, task)

    def _spawn(self, job):
        task = asyncio.ensure_future(job)
        self._tasks.add(task)                           # keep a reference until it finishes
        task.add_done_callback(self._tasks.discard)
        return task

    async def _after(self, stopping, start):
        """Run the person's own scan/connect/disconnect once cancelled attempts have unwound,
        so two connect_device calls never overlap."""
        await asyncio.gather(*filter(None, stopping), return_exceptions=True)
        return await start()

    async def _told(self, job, ok=None, fail=None):
        """Await a suit write and tell the app how it went (ok text optional: silence when the UI shows it)."""
        done = await job
        if done is False and fail:
            self.broadcast(notice("bad", fail))
        elif done is not False and ok:
            self.broadcast(notice("ok", ok))

    async def _stop_recording(self):
        if not await self.suit.send_command(record_packet(False), "Record"):
            self._stop_again = True
            self.broadcast(notice("bad", "The suit didn't answer Stop. Sending it again once the link is back; the key on the watch stops it too"))

    def sync_time(self, auto=False):
        packet = sync_time_packet(int(time.time()), time.localtime().tm_gmtoff)   # tm_gmtoff counts daylight saving
        return self._told(self.suit.send_command(packet, "Time Sync"),
                          ok="Sent this Mac's time to the suit" if auto else "Clock sent to the suit",
                          fail="Couldn't set the suit's clock. Press Sync time on Live")

    def on_connected(self):
        """Just connected: set the suit's clock (recordings are filed by date), unless it's recording.
        Back from a drop that happened mid-recording: never touch the clock. Otherwise wait for the suit's
        info packet (the recording flag comes with it); without it we can't know, so don't sync."""
        if self._stop_again:
            self._stop_again = False
            self._spawn(self._stop_recording())
        if self.hub.rejoined_recording:
            return

        async def later():
            waited = 0.0
            while self.hub.state()["device"] is None:
                if waited >= AUTO_SYNC_S:
                    return
                await asyncio.sleep(AUTO_SYNC_POLL_S)
                waited += AUTO_SYNC_POLL_S
            await asyncio.sleep(AUTO_SYNC_POLL_S)       # the recording flag is a separate signal right after the info
            if self.hub.state()["connected"] and not self.hub.state()["recording"]:
                await self.sync_time(auto=True)
        self._auto_sync = self._spawn(later())

    def on_dropped(self):
        if self._auto_sync is not None:                 # a later connection gets its own check
            self._auto_sync.cancel()
            self._auto_sync = None
        if self.hub.lost is not None:
            self._start_reconnecting()

    # ---- the reconnect loop: at most one, cancelled when the person takes over
    def _retrying(self) -> bool:
        return self._reconnecting is not None and not self._reconnecting.done()

    def _start_reconnecting(self):
        if not self._retrying():
            self._reconnecting = self._spawn(self.reconnect())

    def _stop_reconnecting(self):
        """Cancel the loop (and any connect attempt in flight); returns the task to wait on, or None."""
        task, self._reconnecting = self._reconnecting, None
        if task is None or task.done():
            return None
        task.cancel()
        return task

    async def reconnect(self):
        try:
            for n in range(1, self.hub.lost["tries"] + 1):
                await asyncio.sleep(RECONNECT_S)
                if self.hub.lost is None:               # back
                    return
                self.hub.reconnect_attempt(n)
                self.broadcast(self.hub.state())
                try:
                    await self.suit.connect_device(self.hub.lost["address"])
                except Exception as e:                  # a failed attempt, not the end of the loop
                    self.broadcast(self.hub.log(f"Reconnect attempt {n} failed: {e}"))
                if self.hub.lost is None:
                    return
        finally:
            if self.hub.lost is not None and not self.hub.lost["gave_up"]:   # out of tries, or the loop broke
                self.hub.give_up()
                self.broadcast(self.hub.state())
