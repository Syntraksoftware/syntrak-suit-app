"""The backend's message logic, no I/O: turns suit events into the JSON-ready messages the app reads.

pose    20 Hz, one per angle packet: true-left/right bone rotations plus the raw angles; source "ours" (hub-os: our
        solve, live.stage_bones; calibrated False and no bones before a T-pose) or "leo" (Leo's engine)
sensors 5 Hz snapshot: per-sensor online / rate / still / status / quaternion / restarts, and link rates
state   on change: scanning, found suits, connection, suit info, recording
log     one per log line, with a source the Log tab filters on
cmd_result  hub-os: the hub's answer to every command; a refusal also comes as a log line and a notice
cal     hub-os: 5 Hz while the hub calibrates or shows the result; {"type": "cal", "gone": True} once it stops
pod_rate  hub-os, 1 Hz: how often each pod reaches the watch over CAN (the rates in sensors are Bluetooth, watch to app)
live_pose  20 Hz: our own raw-to-BVH chain on the pods' raw quaternions (backend/live.py)
"""
import re
import struct
import sys
import time
import traceback

from backend.ble.sensors import SensorData, SENSOR_ID_MIN, SENSOR_ID_MAX
from backend.live import Live
from backend.restarts import Restarts

ONLINE_S = 2.0          # a sensor counts as online if it reported within this many seconds
RECONNECT_TRIES = 10    # after an unasked-for drop, try this many times, RECONNECT_S apart (server.py)
RECONNECT_S = 3.0
CAL_GONE_S = 1.0        # no CAL_STATUS for this long: the hub stopped calibrating and showing the result

# hub-os CMD_RESULT (hub-os components/domain/include/domain/hub_rules.h) and CAL_STATUS (ble_proto.h)
CMD_NAMES = {0x01: "Start", 0x02: "Stop", 0x03: "List files", 0x04: "Select file", 0x05: "Download",
             0x06: "Delete", 0x07: "Set clock", 0x08: "Device info", 0x09: "Save remark", 0x0A: "Download",
             0x0B: "Delete folder", 0x0C: "Start calibration", 0x0D: "Cancel calibration", 0x0E: "Redo step"}
STATUS = ["ok", "busy", "not now", "SD card problem", "not supported by this hub", "bad parameters"]
CAL_RESULT = [None, "good", "moved", "unheard", "no_squat", "not_reached"]
UNSUPPORTED = 4
TRACE_MAX = 4000        # characters of an error's traceback kept with its log line


def classify(line: str) -> str:
    if line.startswith("[FW] "):
        return "firmware"
    # developer detail: the characteristic dump, reply sizes, and the Mac's expected conn params miss
    # (macOS can't ask for a faster interval; the Connect page says so)
    if line.startswith(("=====", "Char UUID:")) or "payload len:" in line or "update_connection_parameters" in line:
        return "debug"
    if line.startswith(("[FileMgr]", "[FileList", "[FileRemark")):
        return "files"
    if "[ANGLES]" in line or "[RENDER]" in line:
        return "debug"
    low = line.lower()
    if "refused" in low or "fail" in low or "error" in low or "exception" in low:
        return "warn"
    return "suit"


# the BLE layer's lines, said the way a person reads them (exact line -> text, or prefix -> text + the rest)
PLAIN = {
    "Start scanning Bluetooth devices start with syntrak...": "Scanning for suits…",
    "BLE connected, discovering services...": "Bluetooth link up, reading the suit's channels…",
    "subscribed Real notify channel": "Listening for angles and file replies",
    "subscribed IMU notify channel": "Listening for sensor data",
    "Device connect success": "Connected to the suit",
    "Device disconnected!": "Disconnected",
}
PLAIN_PREFIX = {
    "Connection failed: ": "Couldn't connect: ",
}


class Hub:
    def __init__(self, engine):
        self.engine = engine
        self._scanning = False
        self._devices: dict[str, str] = {}
        self._address = None
        self._linked_at = 0.0
        self._device = None
        self._recording = False
        self._expect_drop = False   # the next disconnect was asked for (Disconnect, or connecting elsewhere)
        self.lost = None            # an unasked-for disconnect: {address, name, recording, attempt, tries, gave_up}
        self.rejoined_recording = False  # this connection ended a drop that happened mid-recording
        self._reset_suit()

    def _reset_suit(self):
        self.frame = None
        self._sensors = {sid: SensorData(sid) for sid in range(SENSOR_ID_MIN, SENSOR_ID_MAX + 1)}
        self._stamp: dict[int, float] = {}          # monotonic time of each sensor's last update
        self._n_imu: dict[int, int] = {}
        self.restarts = Restarts()                  # counted from this connection on
        self._restarted_at: dict[int, float] = {}   # wall clock of each sensor's last restart, sure or likely
        self._n_angle = 0
        self._win_start = None
        self._frame_at_start = None
        self._cal_at = None                         # monotonic time of the last CAL_STATUS
        self._pod_counts = None                     # the last POD_RATE
        self._unsupported_told: set[int] = set()    # commands this hub refused as unsupported, said once
        self.live = Live()                          # a new suit, or the same one back: calibrate again

    # ---- streams
    def on_angles(self, d: dict, now: float | None = None) -> dict:
        """hub-os: the bones come from our solve (Live.bones), calibrated: False before a T-pose; else Leo's engine."""
        self._n_angle += 1
        self.restarts.heard(time.monotonic() if now is None else now)
        self.frame = d.get("frame_cnt")
        angles = {k: v for k, v in d.items() if isinstance(k, int)}
        m = {"type": "pose", "frame": self.frame, "angles": {str(k): list(v) for k, v in angles.items()}}
        if self.hub_os:
            bones = self.live.bones(time.monotonic() if now is None else now)
            return {**m, "source": "ours", "calibrated": bones is not None, "bones": bones or {}}
        return {**m, "source": "leo", "bones": {n: list(q) for n, q in self.engine.solve(angles).items()}}

    def on_imu(self, data: dict, now: float | None = None) -> list[dict]:
        """-> the log lines of the sensors that restarted."""
        now, out = time.monotonic() if now is None else now, []
        for sid, info in data.items():
            s = self._sensors.get(sid) if isinstance(sid, int) else None
            if s is None or "quat" not in info or len(info["quat"]) < 4:
                continue
            s.update(*info["quat"][:4], info.get("status", 0))
            self.live.on_imu(sid, info["quat"][:4], now)
            self._stamp[sid] = now
            self._n_imu[sid] = self._n_imu.get(sid, 0) + 1
            before = self.restarts.count.get(sid, 0)
            if line := self.restarts.on_imu(sid, info["quat"][:4], info.get("status", 0), now):
                if self.restarts.count.get(sid, 0) > before:
                    self._restarted_at[sid] = time.time()
                out.append(self.log(line))
        return out

    def sensors(self, now: float) -> dict:
        dt = None if self._win_start is None else now - self._win_start
        rate = lambda n: round(n / dt, 1) if dt else 0.0        # noqa: E731
        sensors = {}
        for sid, s in self._sensors.items():
            online = sid in self._stamp and now - self._stamp[sid] < ONLINE_S
            sensors[str(sid)] = {"online": online, "rate": rate(self._n_imu.get(sid, 0)), "still": s.is_stationary,
                                 "status": s.status, "q": [s.qw, s.qx, s.qy, s.qz],
                                 "restarts": self.restarts.count.get(sid, 0), "likely": self.restarts.likely.get(sid, 0),
                                 "restarted_at": self._restarted_at.get(sid)}
        fpp = None
        if self._n_angle and self.frame is not None and self._frame_at_start is not None:
            fpp = round((self.frame - self._frame_at_start) / self._n_angle, 2)
        link = {"angle_hz": rate(self._n_angle), "imu_hz": rate(sum(self._n_imu.values())), "frame": self.frame,
                "frames_per_packet": fpp}
        self._win_start, self._frame_at_start = now, self.frame
        self._n_imu, self._n_angle = {}, 0
        return {"type": "sensors", "link": link, "sensors": sensors}

    # ---- hub-os replies
    def on_cmd_result(self, p: bytes) -> list[dict]:
        cmd, code, detail = p[0], p[1], int.from_bytes(p[2:4], "little")
        name, status = CMD_NAMES.get(cmd, f"command 0x{cmd:02X}"), STATUS[code] if code < len(STATUS) else f"status {code}"
        out = [{"type": "cmd_result", "cmd": cmd, "name": name, "status": status, "detail": detail}]
        if code:
            text = f"The hub refused {name}: {status}"
            out.append(self.log(text))
            if code != UNSUPPORTED or cmd not in self._unsupported_told:   # an unsupported one: say so once
                out.append({"type": "notice", "tone": "bad", "text": text})
            if code == UNSUPPORTED:
                self._unsupported_told.add(cmd)
        return out

    def on_cal_status(self, p: bytes, now: float | None = None) -> dict:
        step, ms_left, online, moving, squats = struct.unpack_from("<BHHHB", p)
        self._cal_at = time.monotonic() if now is None else now
        ids = lambda mask: [i + 1 for i in range(SENSOR_ID_MAX) if mask >> i & 1]      # noqa: E731
        results = [{"result": CAL_RESULT[r] if r < len(CAL_RESULT) else None, "pod": pod or None} for r, pod in zip(p[8:11], p[11:14])]
        self.live.on_cal(step, ms_left, [r["result"] for r in results], self._cal_at)   # the watch's calibration, ours too
        return {"type": "cal", "step": step, "ms_left": ms_left, "online": ids(online), "moving": ids(moving),
                "squats": squats, "results": results}

    def on_pod_rate(self, p: bytes) -> dict | None:
        """The watch's counts since power on, less the last ones: Hz per pod. None for the first packet."""
        now, last = struct.unpack_from("<I26H", p), self._pod_counts
        self._pod_counts = now
        ms = now[0] - last[0] if last else 0
        if not 0 < ms < 300_000:        # the watch restarted, or so long ago that a u16 count may have wrapped twice
            return None
        hz = [round(((b - a) & 0xFFFF) * 1000 / ms, 1) for a, b in zip(last[1:], now[1:])]
        return {"type": "pod_rate", "pods": {str(i + 1): {"hz": hz[i], "raw": hz[i + 13]} for i in range(SENSOR_ID_MAX)}}

    def silences(self, p: bytes, now: float | None = None) -> list[dict]:
        """The same packet -> the log lines of the silences the watch saw too (restarts.py)."""
        n, out = struct.unpack_from("<I26H", p), []
        for sid, line in self.restarts.on_counts(n[0], dict(enumerate(n[1:14], 1)), time.monotonic() if now is None else now):
            if "likely" in line:
                self._restarted_at[sid] = time.time()
            out.append(self.log(line))
        return out

    def cal_gone(self, now: float) -> dict | None:
        """Once, when CAL_STATUS stops: the hub is back to Ready (or recording)."""
        if self._cal_at is None or now - self._cal_at < CAL_GONE_S:
            return None
        self._cal_at = None
        return {"type": "cal", "gone": True}

    @property
    def hub_os(self) -> bool:
        return bool(self._device and self._device["fw"].startswith("hub-os"))

    # ---- state
    def set_scanning(self, on: bool):
        self._scanning = on
        if on:
            self._devices.clear()

    def add_device(self, address: str, name: str):
        self._devices[address] = name

    def set_connected(self, address):
        if address is None and self._address is not None and not self._expect_drop:
            name = (self._device or {}).get("name") or self._devices.get(self._address, self._address)
            self.lost = {"address": self._address, "name": name, "recording": self._recording,
                         "attempt": 0, "tries": RECONNECT_TRIES, "gave_up": False}
        if address is None:
            self._expect_drop = False
        else:
            self.rejoined_recording = bool(self.lost and self.lost["recording"])
            self.lost = None
        self._address, self._linked_at = address, time.monotonic()
        if address is None:
            self._device, self._recording = None, False
            self._reset_suit()

    # ---- reconnecting after a drop the person didn't ask for (server.py runs the attempts)
    def user_took_over(self, drops=False):
        """Disconnect, connect, scan or Stop trying from the app: stop retrying. `drops`: the command ends the
        current link (Disconnect, or Connect while connected), so the drop that follows is expected. A scan doesn't
        drop the link, and arming here would make the next real drop look asked-for."""
        if drops:
            self._expect_drop = self._address is not None
        self.lost = None

    def reconnect_attempt(self, n: int):
        self.lost["attempt"] = n

    def give_up(self):
        self.lost["gave_up"] = True

    def retry(self):
        """Try again after giving up: a fresh round of attempts for the same suit."""
        self.lost = {**self.lost, "attempt": 0, "gave_up": False}

    def set_device(self, hw: str, fw: str, name: str, battery: int, battery_mv: int = 0):
        self._device = {"hw": hw, "fw": fw, "name": name, "battery_v": battery_mv / 1000 or None,
                        "battery": None if not battery_mv and "hub-os" in fw else min(100, max(0, battery))}   # no volts from hub-os: not measured

    def set_recording(self, on: bool):
        self._recording = bool(on)

    def state(self) -> dict:
        return {"type": "state", "scanning": self._scanning,
                "devices": [{"address": a, "name": n} for a, n in self._devices.items()],
                "connected": self._address is not None, "address": self._address,
                "device": self._device, "recording": self._recording, "lost": self.lost and dict(self.lost)}

    def log(self, line: str) -> dict:
        m = {"type": "log", "source": classify(line), "line": self._plain(line)}   # classify the raw words
        detail = self._detail(line, m["line"])
        return {**m, "detail": detail} if detail else m

    def _detail(self, raw: str, plain: str) -> dict:
        """What was going on when the line was written, for the Log's opened row. Only what is known."""
        d = {} if raw == plain else {"raw": raw}
        if self._address is not None:
            now, dev = time.monotonic(), self._device or {}
            d.update(address=self._address, suit=dev.get("name"), fw=dev.get("fw"), linked_s=round(now - self._linked_at),
                     recording=self._recording, pods=sorted(i for i, t in self._stamp.items() if now - t < ONLINE_S),
                     data_age_s=round(now - max(self._stamp.values()), 1) if self._stamp else None, frame=self.frame)
        if sys.exc_info()[0]:                       # logged while handling an error: where it came from
            d["trace"] = traceback.format_exc()[-TRACE_MAX:]
        return {k: v for k, v in d.items() if v is not None}

    def _plain(self, line: str) -> str:
        if line in PLAIN:
            return PLAIN[line]
        for old, new in PLAIN_PREFIX.items():
            if line.startswith(old):
                return new + line[len(old):]
        m = re.fullmatch(r"(\d+) Syntrak devices found", line)
        if m:
            n = int(m[1])
            return "No suits found" if n == 0 else f"Found {n} suit{'s' if n > 1 else ''}"
        for pre, say in (("Start connecting to: ", "Connecting to {}…"), ("BLE disconnected unexpectedly: ", "Lost the Bluetooth link to {}")):
            if line.startswith(pre):
                addr = line[len(pre):]
                return say.format(self._devices.get(addr, addr))
        return line
