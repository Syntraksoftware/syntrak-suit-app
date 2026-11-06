"""The backend's message logic, no I/O: turns suit events into the JSON-ready messages the app reads.

pose    20 Hz, one per angle packet: true-left/right bone rotations plus the raw angles
sensors 5 Hz snapshot: per-sensor online / rate / still / status / quaternion, and link rates
state   on change: scanning, found suits, connection, suit info, recording
log     one per log line, with a source the Log tab filters on
"""
import time

from backend.ble.sensors import SensorData, SENSOR_ID_MIN, SENSOR_ID_MAX

ONLINE_S = 2.0          # a sensor counts as online if it reported within this many seconds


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
    if "fail" in low or "error" in low or "exception" in low:
        return "warn"
    return "suit"


class Hub:
    def __init__(self, engine):
        self.engine = engine
        self._scanning = False
        self._devices: dict[str, str] = {}
        self._address = None
        self._device = None
        self._recording = False
        self._reset_suit()

    def _reset_suit(self):
        self.frame = None
        self._sensors = {sid: SensorData(sid) for sid in range(SENSOR_ID_MIN, SENSOR_ID_MAX + 1)}
        self._stamp: dict[int, float] = {}          # monotonic time of each sensor's last update
        self._n_imu: dict[int, int] = {}
        self._n_angle = 0
        self._win_start = None
        self._frame_at_start = None

    # ---- streams
    def on_angles(self, d: dict) -> dict:
        self._n_angle += 1
        self.frame = d.get("frame_cnt")
        angles = {k: v for k, v in d.items() if isinstance(k, int)}
        bones = self.engine.solve(angles)
        return {"type": "pose", "frame": self.frame,
                "bones": {n: list(q) for n, q in bones.items()},
                "angles": {str(k): list(v) for k, v in angles.items()}}

    def on_imu(self, data: dict, now: float | None = None) -> None:
        now = time.monotonic() if now is None else now
        for sid, info in data.items():
            s = self._sensors.get(sid) if isinstance(sid, int) else None
            if s is None or "quat" not in info or len(info["quat"]) < 4:
                continue
            s.update(*info["quat"][:4], info.get("status", 0))
            self._stamp[sid] = now
            self._n_imu[sid] = self._n_imu.get(sid, 0) + 1

    def sensors(self, now: float) -> dict:
        dt = None if self._win_start is None else now - self._win_start
        rate = lambda n: round(n / dt, 1) if dt else 0.0        # noqa: E731
        sensors = {}
        for sid, s in self._sensors.items():
            online = sid in self._stamp and now - self._stamp[sid] < ONLINE_S
            sensors[str(sid)] = {"online": online, "rate": rate(self._n_imu.get(sid, 0)), "still": s.is_stationary,
                                 "status": s.status, "q": [s.qw, s.qx, s.qy, s.qz]}
        fpp = None
        if self._n_angle and self.frame is not None and self._frame_at_start is not None:
            fpp = round((self.frame - self._frame_at_start) / self._n_angle, 2)
        link = {"angle_hz": rate(self._n_angle), "imu_hz": rate(sum(self._n_imu.values())), "frame": self.frame,
                "frames_per_packet": fpp}
        self._win_start, self._frame_at_start = now, self.frame
        self._n_imu, self._n_angle = {}, 0
        return {"type": "sensors", "link": link, "sensors": sensors}

    # ---- state
    def set_scanning(self, on: bool):
        self._scanning = on
        if on:
            self._devices.clear()

    def add_device(self, address: str, name: str):
        self._devices[address] = name

    def set_connected(self, address):
        self._address = address
        if address is None:
            self._device, self._recording = None, False
            self._reset_suit()

    def set_device(self, hw: str, fw: str, name: str, battery: int):
        self._device = {"hw": hw, "fw": fw, "name": name, "battery": max(0, min(100, battery))}

    def set_recording(self, on: bool):
        self._recording = bool(on)

    def state(self) -> dict:
        return {"type": "state", "scanning": self._scanning,
                "devices": [{"address": a, "name": n} for a, n in self._devices.items()],
                "connected": self._address is not None, "address": self._address,
                "device": self._device, "recording": self._recording}

    def log(self, line: str) -> dict:
        return {"type": "log", "source": classify(line), "line": line}
