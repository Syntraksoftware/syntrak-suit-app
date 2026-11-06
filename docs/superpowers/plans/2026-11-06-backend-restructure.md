# Backend Restructure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the suit-facing Python into a `backend/` package that the PyQt app keeps using unchanged, and add a headless backend (`python -m backend`) that streams true-left/right poses, sensor health, state and logs over a local WebSocket for the coming Tauri app.

**Architecture:** `backend/ble` (BleManager, reassembler, sensor parser, command packets), `backend/files` (download manager), `backend/pose` (Leo's `Qt3DSkeletonWidget` driven headless as a pose engine, then un-mirrored), `backend/hub.py` (pure message logic), `backend/server.py` (WebSocket transport), `backend/__main__.py` (wiring under an offscreen QApplication + qasync). Old root modules become one-line re-exports so Leo's imports and branches keep working.

**Tech Stack:** Python 3.13, PyQt6 6.7.0 (+ Qt3D), bleak 3.0.2, qasync 0.28.0, websockets 17.4 (new), pytest 9.2.0 (dev).

**Spec:** `docs/superpowers/specs/2026-11-06-syntrak-suit-app-design.md` (sections "Decided", "Constraints", "Restructure first"). The Tauri frontend is a separate, later plan.

## Global Constraints

- Leo's `skeleton_qt3d_view.py` and `bvh_player.py` are not edited and not moved. `log_util.py` stays at the root (both import it).
- The PyQt app (`python main.py`) must behave exactly as before; `tools/ui_smoke.py` is the regression check.
- Each moved module leaves a one-line re-export at its old root path.
- Left and right are true, not mirrored: the wearer's left arm moves the left bones.
- macOS first; nothing Windows-only may break (the `update_connection_parameters` call stays guarded as it is).
- Command writes use `response=True` (already in `ble_manager.py`); keep it.
- Pin versions with `==` in `requirements.txt` (`websockets==17.4`) and a new `requirements-dev.txt` (`pytest==9.2.0`).
- Backend listens on `127.0.0.1:8765` only.
- Tests live in `backend/tests/`; run with `.venv/bin/python -m pytest -q` from the repo root.

## Review Focus

- **The suit drops mid-stream:** the backend broadcasts `connected: false`, stops sending poses, keeps running, and a later reconnect streams again. Test in Task 4.
- **A client connects late or reconnects:** it gets the current `state` message immediately, not a blank screen until something changes. Test in Task 5.
- **Two clients at once** (dev browser and Tauri window): both receive every broadcast, and one closing does not break the other. Test in Task 5.
- **A malformed or unknown command:** ignored with a `warn` log message; the connection stays open. Test in Task 5.
- **An angle packet from old firmware** (166-byte payload, no `frame_cnt`): `frame` is `null`, the pose is still produced. Test in Task 4.

---

### Task 1: Package skeleton, test runner, reassembler move

**Files:**
- Create: `backend/__init__.py`, `backend/ble/__init__.py` (both empty)
- Create: `backend/ble/reassembler.py` (content of `bleNotifyReassembler.py`, minus its `__main__` self-check)
- Modify: `bleNotifyReassembler.py` → one line: `from backend.ble.reassembler import *  # noqa: F401,F403  moved to backend/`
- Create: `backend/tests/__init__.py`, `backend/tests/test_reassembler.py`
- Create: `requirements-dev.txt` (`-r requirements.txt` then `pytest==9.2.0`), `pytest.ini` (`[pytest]` / `testpaths = backend/tests`)

**Interfaces:**
- Produces: `backend.ble.reassembler.BleNotifyReassembler` with `feed(data: bytes) -> Iterator[bytes]` (unchanged behaviour).

- [ ] **Step 1: Install pytest:** `.venv/bin/pip install pytest==9.2.0`
- [ ] **Step 2: Write the failing tests** (port the current self-check):

```python
from backend.ble.reassembler import BleNotifyReassembler

def frag(flags, total, off, data):
    return bytes([flags]) + total.to_bytes(2, "little") + off.to_bytes(2, "little") + data

BIG = bytes(range(256)) * 2 + b"xyz"            # 515 B, three fragments
SINGLE = b"\x01" + b"A" * 172                     # one-fragment angle packet

def test_single_fragment_between_fragments_keeps_both():
    r, out = BleNotifyReassembler(), []
    for f in (frag(0x01, len(BIG), 0, BIG[:239]), frag(0x03, len(SINGLE), 0, SINGLE),
              frag(0x00, len(BIG), 239, BIG[239:478]), frag(0x02, len(BIG), 478, BIG[478:])):
        out += list(r.feed(f))
    assert out == [SINGLE, BIG]

def test_missing_fragment_drops_packet():
    r = BleNotifyReassembler()
    out = list(r.feed(frag(0x01, len(BIG), 0, BIG[:239]))) + list(r.feed(frag(0x02, len(BIG), 478, BIG[478:])))
    assert out == []

def test_old_import_path_still_works():
    import bleNotifyReassembler
    assert bleNotifyReassembler.BleNotifyReassembler is BleNotifyReassembler
```

- [ ] **Step 3: Run:** `.venv/bin/python -m pytest -q` → FAIL (`ModuleNotFoundError: backend`)
- [ ] **Step 4: Create the package, move the class, write the shim.**
- [ ] **Step 5: Run:** `.venv/bin/python -m pytest -q` → 3 passed
- [ ] **Step 6: Commit:** `git add backend bleNotifyReassembler.py requirements-dev.txt pytest.ini && git commit -m "refactor: backend/ble/reassembler + pytest"`

---

### Task 2: Move the BLE manager, sensor parser and download manager; command packets

**Files:**
- Create: `backend/ble/manager.py` (from `ble_manager.py`; its import becomes `from backend.ble.reassembler import BleNotifyReassembler`)
- Create: `backend/ble/sensors.py` (from `sensor_data_parser.py`)
- Create: `backend/files/__init__.py`, `backend/files/download.py` (from `download_manager.py`)
- Create: `backend/ble/commands.py`
- Modify (shims, one line each): `ble_manager.py`, `sensor_data_parser.py`, `download_manager.py`
- Modify imports: `main.py:7`, `ui/main_window.py:14`, `ui/bvh_file_dialog.py:10`, `ui/sensor_viewer_dialog.py:21` → `backend.*`
- Modify: `ui/main_window.py` `on_toggle_record_click` and `on_sync_system_time` build their packets with `backend.ble.commands` (same bytes as today)
- Modify: `backend/ble/manager.py` 0x05 branch: emit `"[FW] " + text` so firmware lines can be told apart
- Create: `tools/ui_smoke.py` (copy `/private/tmp/claude-501/-Users-matthewng-Desktop-SyntrakView/564df86f-313e-4155-b0c1-8bde219f8cc5/scratchpad/ui_smoke.py`, replacing its hard-coded repo path and BVH path with the repo root and `$SMOKE_BVH`. It builds `MainWindow`, fakes connect + device info + 25 angle packets + IMU for 7 sensors, visits every page, loads a BVH from `$SMOKE_BVH` if set, asserts live data never reaches the 3D view in Playback; runs on the real display because Qt3D crashes on `offscreen` once shown)
- Test: `backend/tests/test_ble.py`

**Interfaces:**
- Consumes: Task 1 reassembler.
- Produces:
  - `backend.ble.manager.BleManager` (unchanged signals: `sig_angle_data(dict)`, `sig_imu_data(dict)`, `sig_device_info(str,str,str,int)`, `sig_recording_state(bool)`, `sig_connected(str)`, `sig_disconnected()`, `sig_device_found(str,str)`, `sig_scan_start()`, `sig_scan_finished()`, `sig_log(str)`, file signals) and coroutines `start_scan()`, `connect_device(addr)`, `disconnect()`, `send_command(data: bytes, info: str)`.
  - `backend.ble.sensors.SensorDataParser`, `SensorData`, `SENSOR_NAMES`.
  - `backend.ble.commands.record_packet(on: bool) -> bytes`, `sync_time_packet(utc_ts: int, tz_offset_sec: int) -> bytes`.

- [ ] **Step 1: Write the failing tests**

```python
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
    s = SensorData(10); s.update(0.06, -0.67, 0.05, -0.74, 0x11)
    assert s.is_running and s.is_stationary and not s.is_cal_valid and s.is_fresh

def test_old_import_paths_still_work():
    import ble_manager, sensor_data_parser, download_manager
    from backend.ble.manager import BleManager
    from backend.files.download import DownloadManager
    assert ble_manager.BleManager is BleManager and download_manager.DownloadManager is DownloadManager
    assert sensor_data_parser.SensorDataParser.__module__ == "backend.ble.sensors"
```

- [ ] **Step 2: Run:** `.venv/bin/python -m pytest -q backend/tests/test_ble.py` → FAIL (import errors)
- [ ] **Step 3: Move the three modules, add `commands.py`, write the shims, re-point the four imports, use `commands.py` in `ui/main_window.py`, add the `[FW] ` prefix.**
- [ ] **Step 4: Run:** `.venv/bin/python -m pytest -q` → all pass
- [ ] **Step 5: Regression check on the Mac display:** `.venv/bin/python tools/ui_smoke.py /tmp/shots` → prints `UI SMOKE OK` (a window flashes up; expected)
- [ ] **Step 6: Commit:** `git commit -m "refactor: move BLE, sensors, downloads into backend/; command packets"`

---

### Task 3: Pose engine (Leo's algorithm, headless) and un-mirroring

**Files:**
- Create: `backend/pose/__init__.py`, `backend/pose/engine.py`
- Create: `backend/tests/conftest.py` (session fixture `qapp`: sets `QT_QPA_PLATFORM=offscreen` before importing PyQt6, returns one `QApplication`)
- Test: `backend/tests/test_pose.py`

**Interfaces:**
- Produces:
  - `backend.pose.engine.unmirror(pose: dict[str, tuple[float, float, float, float]]) -> dict[str, tuple[float, float, float, float]]`: swaps every `_L`/`_R` bone name pair and reflects each quaternion `(w, x, y, z)` across the sagittal plane to `(w, x, -y, -z)`; unsided bones are reflected but keep their name.
  - `class PoseEngine` (needs a `QApplication`): `__init__()` builds `skeleton_qt3d_view.Qt3DSkeletonWidget()` and stops its `_update_timer`; `solve(angles: dict[int, list[float]]) -> dict[str, tuple[float, float, float, float]]` passes a copy of `angles` (no `frame_cnt` key) to `widget.update_angles`, calls `widget._update_poses()`, reads each `bone.joint_transform.rotation()` (`scalar(), x(), y(), z()`) keyed by `bone.name`, returns `unmirror(...)`.
  - `BONE_NAMES: list[str]` = the 19 names of `skeleton_qt3d_view.BONES` in order.

- [ ] **Step 1: Write the failing tests**

```python
from backend.pose.engine import unmirror, PoseEngine, BONE_NAMES

def test_unmirror_swaps_sides_and_reflects():
    out = unmirror({"UpperArm_L": (1, 0, 0, 0), "UpperArm_R": (0.9, 0.1, 0.2, 0.3), "Hips": (0.8, 0.1, 0.2, 0.3)})
    assert out["UpperArm_L"] == (0.9, 0.1, -0.2, -0.3)
    assert out["UpperArm_R"] == (1, 0, 0, 0)
    assert out["Hips"] == (0.8, 0.1, -0.2, -0.3)

def test_engine_returns_every_bone(qapp):
    pose = PoseEngine().solve({})
    assert set(pose) == set(BONE_NAMES) and len(BONE_NAMES) == 19
    for w, x, y, z in pose.values():
        assert abs(w * w + x * x + y * y + z * z - 1) < 1e-4

def test_left_sensor_moves_left_bones_only(qapp):   # true left/right after the widget's mirror swap
    rest = PoseEngine().solve({})
    moved = PoseEngine().solve({10: [30.0, 20.0, 10.0]})   # S10 = wearer's left upper arm
    assert moved["UpperArm_L"] != rest["UpperArm_L"]
    assert moved["UpperArm_R"] == rest["UpperArm_R"]

def test_frame_cnt_key_is_ignored(qapp):
    assert PoseEngine().solve({"frame_cnt": 7, 1: [0.0, 0.0, 0.0]}) is not None
```

- [ ] **Step 2: Run:** `.venv/bin/python -m pytest -q backend/tests/test_pose.py` → FAIL (`ModuleNotFoundError: backend.pose`)
- [ ] **Step 3: Implement `engine.py`** as specified in Interfaces. `solve` drops non-int keys before calling `update_angles`.
- [ ] **Step 4: Run:** `.venv/bin/python -m pytest -q` → all pass. If `test_left_sensor_moves_left_bones_only` fails with the right side moving, the widget did not swap as described (`update_angles` `_LR_MAP`); stop and report rather than adjusting the test.
- [ ] **Step 5: Commit:** `git commit -m "feat: headless pose engine around Qt3DSkeletonWidget, true left/right"`

---

### Task 4: Hub, the message logic

**Files:**
- Create: `backend/hub.py`
- Test: `backend/tests/test_hub.py`

**Interfaces:**
- Consumes: `PoseEngine.solve` (Task 3; tests pass a fake with the same method), `SensorDataParser` (Task 2).
- Produces `class Hub(engine)`, every method returning plain JSON-ready dicts (string keys):
  - `on_angles(d: dict) -> dict` → `{"type": "pose", "frame": int | None, "bones": {name: [w, x, y, z]}, "angles": {"1": [y, x, z], …}}`; counts the packet.
  - `on_imu(data: dict) -> None` (the `sig_imu_data` dict); updates its parser and per-sensor counts.
  - `sensors(now: float) -> dict` → `{"type": "sensors", "link": {"angle_hz": float, "imu_hz": float, "frame": int | None, "frames_per_packet": float | None}, "sensors": {"1"…"13": {"online": bool, "rate": float, "still": bool, "status": int, "q": [w, x, y, z]}}}`; rates over the time since the previous call; online = updated within 2000 ms.
  - `state() -> dict` → `{"type": "state", "scanning": bool, "devices": [{"address", "name"}], "connected": bool, "address": str | None, "device": {"hw", "fw", "name", "battery"} | None, "recording": bool}`, with setters `set_scanning(bool)`, `add_device(address, name)`, `set_connected(address | None)`, `set_device(hw, fw, name, battery)`, `set_recording(bool)`. Disconnect clears `device`, `recording`, the last frame and the parser.
  - `log(line: str) -> dict` → `{"type": "log", "source": classify(line), "line": line}`.
  - `classify(line: str) -> str`: `"firmware"` if it starts with `[FW] `; `"files"` if it starts with `[FileMgr]`, `[FileList` or `[FileRemark`; `"debug"` if it contains `[ANGLES]` or `[RENDER]`; `"warn"` if it contains `fail`, `error` or `exception` (any case); else `"suit"`.

- [ ] **Step 1: Write the failing tests.** Add to `backend/tests/conftest.py` a `hub` fixture returning `Hub(FakeEngine())`, where `FakeEngine.solve` returns `{"Hips": (1, 0, 0, 0)}`; import `classify` from `backend.hub`:

```python
def test_pose_message(hub):
    m = hub.on_angles({1: [10.0, 0.0, 0.0], "frame_cnt": 2516})
    assert m == {"type": "pose", "frame": 2516, "bones": {"Hips": [1, 0, 0, 0]}, "angles": {"1": [10.0, 0.0, 0.0]}}

def test_old_firmware_packet_has_no_frame(hub):
    assert hub.on_angles({1: [0.0, 0.0, 0.0]})["frame"] is None

IMU10 = {10: {"online": True, "quat": (0.06, -0.67, 0.05, -0.74), "status": 0x11}}

def test_sensor_health_and_rates(hub):
    hub.on_imu(IMU10, now=99.5)
    hub.sensors(now=100.0)                    # starts the rate window
    for _ in range(20):
        hub.on_imu(IMU10, now=100.5)
    m = hub.sensors(now=101.0)                # 20 notifies in 1.0 s
    s10 = m["sensors"]["10"]
    assert s10["online"] and s10["still"] and s10["status"] == 0x11 and s10["rate"] == 20.0
    assert m["sensors"]["2"]["online"] is False

def test_disconnect_clears_suit_state(hub):
    hub.set_connected("57F7BFCA"); hub.set_device("HW_V0.1", "SW_V1.0_202608", "Syntrak Ski Motion Cap Suit Gen1", 100); hub.set_recording(True)
    hub.set_connected(None)
    st = hub.state()
    assert st["connected"] is False and st["device"] is None and st["recording"] is False

def test_classify():
    assert classify("[FW] boot ok") == "firmware"
    assert classify("[FileList Reply] payload len:702") == "files"
    assert classify("Update conn params failed: x") == "warn"
    assert classify("[ANGLES] [HOST..] S1:0/0/0") == "debug"
    assert classify("Device connect success") == "suit"
```

- [ ] **Step 2: Run:** `.venv/bin/python -m pytest -q backend/tests/test_hub.py` → FAIL
- [ ] **Step 3: Implement `backend/hub.py`.** `on_imu(data, now: float | None = None)` stamps each sensor with `now` (default `time.monotonic()`); `sensors(now)` judges online as `now - stamp < 2.0` and rates as counts since the previous `sensors` call divided by the elapsed time. Keep stamps in the hub, not `SensorData.last_update` (that uses wall time).
- [ ] **Step 4: Run:** `.venv/bin/python -m pytest -q` → all pass
- [ ] **Step 5: Commit:** `git commit -m "feat: backend hub, pose/sensors/state/log messages"`

---

### Task 5: WebSocket server and `python -m backend`

**Files:**
- Create: `backend/server.py`, `backend/__main__.py`, `tools/ws_tail.py`
- Modify: `requirements.txt` (+ `websockets==17.4`), `readme.md` (structure, `python -m backend`, `python -m pytest`)
- Test: `backend/tests/test_server.py`

**Interfaces:**
- Consumes: `Hub` (Task 4), `backend.ble.commands` (Task 2), `BleManager` coroutines (Task 2).
- Produces:
  - `class Server(hub, suit)` where `suit` has async `start_scan()`, `connect_device(address)`, `disconnect()`, `send_command(data, info)`: `async start(host="127.0.0.1", port=8765)`, `async stop()`, `broadcast(msg: dict) -> None` (sends to every open client, drops closed ones), and on each new client sends `hub.state()` first.
  - Commands in (JSON text): `{"cmd": "scan"}`, `{"cmd": "connect", "address": str}`, `{"cmd": "disconnect"}`, `{"cmd": "record", "on": bool}` (sends `record_packet`), `{"cmd": "sync_time"}` (sends `sync_time_packet(int(time.time()), -time.timezone)`), `{"cmd": "debug_log", "on": bool}` (sets `log_util.DEBUG_LOG`). Anything else, or invalid JSON: broadcast `hub.log("Ignored command: …")` (classified `warn`), keep the connection.
  - `python -m backend [--port 8765]`: sets `QT_QPA_PLATFORM=offscreen`, builds `QApplication` + qasync loop, `BleManager`, `PoseEngine`, `Hub`, `Server`; wires `sig_angle_data → broadcast(hub.on_angles)`, `sig_imu_data → hub.on_imu`, scan/connect/device/recording signals → hub setters then `broadcast(hub.state())`, `sig_log → broadcast(hub.log)`; a 200 ms timer broadcasts `hub.sensors(time.monotonic())` while connected. Port in use: prints `Port 8765 is in use; is another backend running?` and exits 1.
  - `tools/ws_tail.py`: connects, prints per-second counts of each message `type` and the last `state`.

- [ ] **Step 1: Install:** `.venv/bin/pip install websockets==17.4`
- [ ] **Step 2: Write the failing tests** (a `FakeSuit` records `sent` packets and calls; each test runs `asyncio.run(...)` on port 0 or a free port):

```python
def test_new_client_gets_state_first(): ...        # first message type == "state"
def test_record_command_sends_packet(): ...        # {"cmd":"record","on":true} → suit.sent == [b"\x01\x00\x00"]
def test_broadcast_reaches_two_clients_and_survives_one_closing(): ...
                                                   # both get {"type":"pose"}; close one; the other still gets the next
def test_bad_json_and_unknown_command_are_ignored(): ...
                                                   # send "not json" and {"cmd":"fly"}: two "log" messages with source "warn"; then {"cmd":"scan"} still works
```

- [ ] **Step 3: Run:** `.venv/bin/python -m pytest -q backend/tests/test_server.py` → FAIL
- [ ] **Step 4: Implement `server.py` and `__main__.py`.**
- [ ] **Step 5: Run:** `.venv/bin/python -m pytest -q` → all pass
- [ ] **Step 6: Real suit on the Mac** (PyQt app closed): terminal 1 `.venv/bin/python -m backend`; terminal 2 `.venv/bin/python tools/ws_tail.py` and send scan + connect (ws_tail takes `--connect` to scan and connect to the first Syntrak found). Expect `pose` ≈ 20/s, `sensors` 5/s, `state` with `connected: true` and the suit's HW/FW/battery. Then switch the suit off: `state` shows `connected: false`, the backend keeps running.
- [ ] **Step 7: Regression:** `.venv/bin/python tools/ui_smoke.py /tmp/shots` → `UI SMOKE OK`; `python main.py` with the suit still connects, streams and lists SD files.
- [ ] **Step 8: Commit:** `git commit -m "feat: backend WebSocket server, python -m backend"`
