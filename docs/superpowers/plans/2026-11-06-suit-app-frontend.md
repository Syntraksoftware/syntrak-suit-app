# Suit App Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Syntrak Suit desktop app in `app/`: Tauri 2 + React 19 + Vite + three.js in Telos's look, eight tabs, the Telos skier following the suit in real time, fed by the Python backend (`python -m backend`) over `ws://127.0.0.1:8765`.

**Architecture:** One React document with hash routes (`#/connect`, `#/live`, …) inside a Telos-style shell (rail, topbar, sub-bar). `src/link.js` holds the WebSocket and a reducer-built store the pages read. `src/stage/` builds a proxy `THREE.Skeleton` of our 19 bones, sets it from each `pose` message (slerped to the display rate), and lets Telos's own `character.js` retarget it onto the skier. Tauri starts the backend from the repo's venv when the app opens. The backend gains file commands for the SD card tab first.

**Tech Stack:** react 19.3.0, react-dom 19.3.0, three 0.169.0, @fontsource/inter-tight 5.3.0, @tauri-apps/api 2, @tauri-apps/plugin-shell 2; dev: vite 6, @vitejs/plugin-react 5.2.0, vitest 5.0.5, jsdom 26.1.0, @testing-library/react 16.3.3, @tauri-apps/cli 2.12.2. Node 24, Rust 1.97 (present).

**Spec:** `docs/superpowers/specs/2026-11-06-syntrak-suit-app-design.md`. Approved mockup: `.superpowers/brainstorm/94738-1793965339/content/tabs-v6.html` (local, git-ignored): its markup and CSS are the reference for every page's layout.

## Global Constraints

- Look: Telos `src/ui.css` copied verbatim (tokens `--bg --panel --sunken --line --line-strong --text --muted --faint --ink --est --dev --flat --ok --warn --bad --sel`); Inter Tight from `@fontsource/inter-tight` as `'Syntrak'`; the logo is `public/brand/syntrak-horizontal.png`, never typed out.
- UI copy: no em dashes (use `·` or a colon); data as figures, never tables; never show a value the suit didn't send (mark it `·`).
- Left/right are true (the backend already un-mirrors); no tab shows a calibrated/not-calibrated state; the Live tag reads `Calibrate on the watch`.
- Panels refresh at 2 to 5 Hz; only the 3D runs at display rate.
- Plain JS, no TypeScript, no lint; tests beside what they test (`*.test.js(x)`), Vitest + jsdom, WebGL faked (no real renderer in tests).
- Copied Telos files keep a first-line comment `// Copied from Telos <path> @ <commit>; keep in sync by hand.`
- macOS first. Dev port 1421 (Telos uses 1420).
- Backend tests: `.venv/bin/python -m pytest -q`; frontend tests: `cd app && npm test`.

## Review Focus

- **The backend isn't running or dies:** the topbar chip reads `Backend · not running`, every page stays usable, and the link reconnects on its own once the backend is back. Test in Task 3.
- **The suit drops mid-stream:** the skier returns to rest, tags show `Not connected`, Live doesn't keep animating the last pose. Test in Task 5.
- **Leg sensors off (S2–S7, as today):** posture figures read `·` with "needs S4–S7", the skier's legs stay at rest, nothing throws. Test in Task 5.
- **Angles past ±180°:** Graphs wraps them and never draws a vertical line across the chart at the wrap. Test in Task 9.
- **A download while switching tabs:** the SD card download keeps progressing (it lives in the backend; the page only reads `downloads`). Test in Task 1.

---

### Task 1: Backend file commands for the SD card

**Files:**
- Create: `backend/files/commands.py`, `backend/files/service.py`
- Modify: `backend/server.py` (route new commands), `backend/__main__.py` (wire file signals)
- Test: `backend/tests/test_files.py`

**Interfaces:**
- Produces `backend.files.commands`: `CMD_LIST_DIR=0x03, CMD_FILE_SELECT=0x04, CMD_FILE_DELETE=0x06, CMD_SAVE_REMARK=0x09, CMD_DELETE_DIR=0x0B`; `packet(cmd: int, payload: bytes) -> bytes` (`cmd + len LE2 + payload`); `list_dir_packet(path)`, `select_packet(path)`, `delete_packet(path, is_dir: bool)`, `remark_packet(path, text)` (payload `len(path) LE2 + path + len(text) LE2 + text`, text cut to 200 chars, UTF-8); `parse_chunk(payload) -> (total, offset, data)` (`total LE4, offset LE4, len LE2, data`, `None` if under 10 bytes).
- Produces `class Files(send, download_dir: str)` (`send(bytes)` queues a command): `list_dir(path)`, `select(path)`, `save_remark(path, text)`, `delete(path, is_dir)`, `download(path) -> None` (adds a `DownloadManager` task saving to `download_dir/<basename>`), `on_list(payload) -> dict` → `{"type": "files", "path": str, "items": [...]}` (the suit's JSON), `on_remark(payload) -> dict` → `{"type": "remark", "path": <last selected>, "text": str}`, `on_chunk(payload)`, `on_batch_end(next_offset)`, `downloads() -> dict` → `{"type": "downloads", "dir": str, "tasks": [{"remote", "local", "status", "received", "total"}]}`, and a callback `on_change` fired when any task's status or progress changes.
- Server commands added: `list_dir {path}`, `select {path}`, `save_remark {path, text}`, `delete {path, dir}`, `download {path}`, `set_download_dir {path}`. Default download dir `~/Desktop/bvhdownload` (created if missing).

- [ ] **Step 1: Failing tests:** `test_packets_match_pyqt_dialog` (`list_dir_packet("/sdcard/Syntrak_records") == b"\x03\x17\x00/sdcard/Syntrak_records"`; `remark_packet("/a.bvh", "hi") == b"\x09\x0c\x00" + b"\x06\x00/a.bvh" + b"\x02\x00hi"`; `delete_packet("/d", True)[0] == 0x0B`; `delete_packet("/d.bvh", False)[0] == 0x06`); `test_parse_chunk`; `test_on_list_reads_suit_json` (payload `b'{"path":"/sdcard/Syntrak_records","items":[{"name":"20261106","type":"dir"}]}'`); `test_download_survives_page_switch` (with a `QApplication` fixture: `download("/sdcard/x/1.bvh")`, feed `on_chunk` for a 10-byte file in two chunks + `on_batch_end`, assert the file exists in `tmp_path` with those bytes and `downloads()["tasks"][0]["status"]` is the finished status); server test `test_list_dir_command_sends_packet`.
- [ ] **Step 2: Run** `.venv/bin/python -m pytest -q backend/tests/test_files.py` → FAIL (import error).
- [ ] **Step 3: Implement** `commands.py`, `service.py`; route the commands in `Server._command`; in `__main__.py` wire `sig_file_resp → broadcast(files.on_list)`, `sig_file_remark → broadcast(files.on_remark)`, `sig_file_chunk → files.on_chunk`, `sig_batch_end → files.on_batch_end`, `files.on_change → broadcast(files.downloads())`.
- [ ] **Step 4: Run** `.venv/bin/python -m pytest -q` → all pass.
- [ ] **Step 5: Real suit:** `python -m backend` + a scratch client sending `list_dir` then `download` of a small `.bvh` → `files` message with 14 folders; file lands in `~/Desktop/bvhdownload`.
- [ ] **Step 6: Commit** `feat: backend SD card commands (list, remark, delete, download)`.

### Task 2: Scaffold `app/`, the Telos shell and routes

**Files:**
- Create: `app/package.json` (scripts `dev: vite --port 1421 --strictPort`, `build: vite build`, `test: vitest run`, `app: tauri dev`), `app/vite.config.js` (root `src`, publicDir `../public`, outDir `../dist`, jsdom test env, `setupFiles: ['./test-setup.js']` that fakes `HTMLCanvasElement.getContext`), `app/.gitignore` (`node_modules/ dist/ src-tauri/target/`)
- Create: `app/src/index.html`, `app/src/app.jsx`, `app/src/ui.css` (verbatim from Telos `src/ui.css`), `app/src/shell/Shell.jsx`, `app/src/shell/routes.js`, `app/src/pages/*.jsx` (eight placeholders), `app/public/brand/syntrak-horizontal.png`
- Create: `app/src-tauri/` via `npx tauri init` (productName `Syntrak Suit`, identifier `com.syntrak.suit`, devUrl `http://localhost:1421`, frontendDist `../dist`, window 1440×900, min 1024×680)
- Test: `app/src/shell/Shell.test.jsx`

**Interfaces:**
- Produces `ROUTES` in `routes.js`: `[{key:'connect', group:'SUIT', glyph:'●', label:'Connect'}, {key:'live', group:'SUIT', glyph:'◐', label:'Live'}, {key:'calibrate', …'◎','Calibrate'}, {key:'sensors', …'◫','Sensors'}, {key:'graphs', …'∿','Graphs'}, {key:'sd', group:'RECORDINGS', glyph:'▤', label:'SD card'}, {key:'log', group:'APP', glyph:'≡', label:'Log'}, {key:'settings', group:'APP', glyph:'⚙', label:'Settings', bottom:true}]`; `crumb(key) -> [group title, label]` with group titles `Suit`, `Recordings`, `App`.
- Produces `<Shell route chip subbar>{page}</Shell>` using Telos classes `.app .rail .ri .rh .top .crumb .chip` (rail 184px, topbar 52px); default route `#/connect`.

- [ ] **Step 1: Failing test:** render `<App/>` at `#/live`: rail shows the three group heads and eight items in order, Settings after the spacer; `Live` has class `on`; crumb text is `Suit›Live`; clicking `Graphs` changes `location.hash` to `#/graphs` and the crumb to `Suit›Graphs`.
- [ ] **Step 2: Run** `cd app && npm install && npm test` → FAIL.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** `npm test` → PASS; `npm run app` opens a 1440×900 window titled `Syntrak Suit` showing the rail with the Syntrak logo.
- [ ] **Step 5: Commit** `feat: app scaffold, Telos shell and routes`.

### Task 3: The link to the backend and the store

**Files:** Create `app/src/link.js`, `app/src/store.js`, `app/src/useSuit.js`; Test `app/src/store.test.js`, `app/src/link.test.js`

**Interfaces:**
- `createLink({url = 'ws://127.0.0.1:8765', WebSocketImpl = WebSocket, retryMs = 1000}) -> {subscribe(fn: (msg|{type:'link', up:bool}) => void) -> unsubscribe, send(cmd: object) -> bool, close()}`; reconnects every `retryMs` while closed; `send` returns false when down.
- `reduce(store, msg) -> store` (pure). Store shape: `{up: bool, state: <last state msg>|null, sensors: <last sensors msg>|null, pose: {cur, prev, tCur, tPrev}|null, log: [{source, line}] (≤ 2000, newest last), history: {[sid]: [[t, y, x, z]]} (last 60 s per sensor from pose.angles), files: {[path]: items}, remark: {path, text}|null, downloads: <last downloads msg>|null}`. `{type:'link', up:false}` clears `pose`. A `state` with `connected:false` clears `pose`, `sensors` and `history`.
- `useSuit(selector)` (React hook over one module-level link + store; re-renders at most every 200 ms except for `pose`, which the stage reads directly via `getPose()`).

- [ ] **Step 1: Failing tests:** `log caps at 2000`; `history keeps 60 s and wraps nothing` (raw values stored); `disconnect clears pose, sensors, history`; `link down clears pose and marks up false`; link test with a fake WebSocket class: first socket errors → after `retryMs` a second socket is created; a message on it reaches subscribers; `send` while down returns false.
- [ ] **Step 2: Run** `npm test` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5:** topbar chip: `Backend · not running` when `!up`, `Suit · not connected`, `Suit · connected` (green dot) from `state`. Add to the Shell test.
- [ ] **Step 6: Commit** `feat: backend link and store`.

### Task 4: The stage: proxy rig, Telos skier, views

**Files:** Create `app/src/stage/character.js`, `app/src/stage/skisplay.js` (verbatim copies), `app/public/skier/*` (the four Telos skier files), `app/src/stage/proxy.js`, `app/src/stage/stage.js`, `app/src/stage/Stage.jsx`; Test `app/src/stage/proxy.test.js`

**Interfaces:**
- `PROXY` (in `proxy.js`): our 19 bones as `[ourName, telosName|null, parentIndex, offset]` with offsets copied from `skeleton_qt3d_view.BONES` and names mapped: `Hips→Hips, Pelvis→null (helper), Spine→Spine, Neck→Neck, Head→Head, Shoulder_L→LeftShoulder, UpperArm_L→LeftUpperArm, ForeArm_L→LeftLowerArm, Hand_L→LeftHand, Thigh_L→LeftUpperLeg, Shin_L→LeftLowerLeg, Foot_L→LeftFoot` (and `_R`→`Right…`). Helper bones keep our name.
- `buildProxy() -> THREE.Skeleton` (identity rotations = rest: arms and legs straight down per our offsets); `applyPose(skeleton, prev, cur, a: 0..1)` slerps each bone's quaternion between `prev.bones[name]` and `cur.bones[name]` (`[w,x,y,z]`); missing bones stay at rest.
- `footLift(footYs: number[]) -> number`: the root shift that puts the lowest foot at y = 0.
- `createStage(el) -> {setView('front'|'side'|'top'|'free'|'split'), setShow('skin'|'bones'|'both'), dispose()}`: one renderer; Telos `createCharacter(scene).attach(buildProxy())`; each frame: `a = (now - tCur) / (tCur - tPrev)` clamped to 0..1, `applyPose`, `character.update()`, then `footLift` on the skier's foot bones; split renders front and side viewports; `bones` shows `SkeletonHelper` + joint dots; background `--sunken`.

- [ ] **Step 1: Failing tests:** every `telosName` that isn't null is a key of Telos `BONE_MAP` (copy the key list into the test); `buildProxy().bones.length === 19` and parents match `PROXY`; `applyPose` at `a=0.5` between identity and a 90° Y turn gives a 45° Y turn; `footLift([0.12, 0.30]) === -0.12`, `footLift([-0.05, 0.2]) === 0.05`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Real suit** (backend running): on a scratch route mounting `<Stage/>`: at rest the skier stands in the calibration stance; the wearer's **left** arm raised → the skier's left arm rises (screen right in Front view); Side view shows forward lean from S1. Record what you see in the ledger.
- [ ] **Step 6: Commit** `feat: stage, proxy rig onto the Telos skier`.

### Task 5: Live

**Files:** `app/src/pages/Live.jsx`, `app/src/posture.js`; Test `app/src/posture.test.js`, `app/src/pages/Live.test.jsx`

**Interfaces:**
- `posture(worldQuats: {[ourName]: THREE.Quaternion}, hipsY: number) -> {kneeL, kneeR, lean, hipCm}` (degrees, cm; a field is `null` when its sensors are offline): knee bend = angle between the thigh's and shin's world down-axis (0 = straight); lean = angle between the spine's world up-axis and vertical, in the sagittal plane; hip height = `hipsY * 100`.
- Layout as mockup `p-live`: sub-bar tags (`n sensors offline` warn / `All 13 online` ok; `Calibrate on the watch`; `20.0 Hz` from `sensors.link.angle_hz`), `Sync time` (`{cmd:'sync_time'}`), `● Start recording`/`■ Stop recording` (`{cmd:'record', on}`); stage with view seg (Front, Side, Top, Free, Front + Side) and display seg (Skier, Skeleton, Both); right column Posture (four figures, hint `Knees and hip height need S4–S7 (legs)` when off) and Suit (battery, online n/13, firmware, recording).

- [ ] **Step 1: Failing tests:** `posture` straight legs → knees 0; thigh rest + shin rotated 90° about X → knee 90; spine tilted 30° forward → lean 30; offline legs → `kneeL === null`. Page test with a fake store: `connected:false` → stage gets no pose and tag reads `Not connected`; sensors S2–S7 offline → Posture shows `·` and the hint.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Real suit:** squat and lean in front of the Mac; the four figures move at ≤ 5 Hz, the skier at display rate.
- [ ] **Step 6: Commit** `feat: Live`.

### Task 6: Connect

**Files:** `app/src/pages/Connect.jsx`; Test `app/src/pages/Connect.test.jsx`

Layout as mockup `p-conn`: Nearby suits (from `state.devices`; `Scan again` → `{cmd:'scan'}`, shows `Scanning…` while `state.scanning`; double-click or `Connect` → `{cmd:'connect', address}`; `Disconnect` → `{cmd:'disconnect'}`), Connection steps (done/pending from `state` and the presence of `sensors`), This suit (`state.device`), Channels (static: 2011 notify angles/info/files, 2012 notify sensor quaternions, 2013 write commands, 2014 notify `not used yet`), the macOS link note.

- [ ] **Step 1: Failing test:** with `devices:[{address:'57F7…', name:'Syntrak Ski Motion Cap Suit Gen1'}]`, double-clicking the row sends `{cmd:'connect', address:'57F7…'}`; with `scanning:true` the button reads `Scanning…` and is disabled.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat: Connect`.

### Task 7: Sensors

**Files:** `app/src/pages/Sensors.jsx`, `app/src/stage/suitFigure.js`, `app/src/sensors.js`; Test `app/src/sensors.test.js`

**Interfaces:**
- `MOUNT` (in `sensors.js`): `1:['Hips','Spine02',0.6], 2:['LeftUpLeg','LeftLeg',0.12], 3:['RightUpLeg','RightLeg',0.12], 4:['LeftUpLeg','LeftLeg',0.55], 5:['RightUpLeg','RightLeg',0.55], 6:['LeftLeg','LeftFoot',0.5], 7:['RightLeg','RightFoot',0.5], 8:['LeftShoulder','LeftArm',0.7], 9:['RightShoulder','RightArm',0.7], 10:['LeftArm','LeftForeArm',0.45], 11:['RightArm','RightForeArm',0.45], 12:['LeftForeArm','LeftHand',0.55], 13:['RightForeArm','RightHand',0.55]` (rig bone names); `NAMES` `1:'Waist' … 13:'R forearm'`; `stateOf(sensorMsg) -> 'live'|'stale'|'off'` (`online` and `rate ≥ 5` → live; `online` and slower → stale; else off); `layoutLabels(points: [{sid, x, y}], width) -> [{sid, side, x, y}]` (wearer's right side → left column; sorted by y; min gap 50 px).
- `createSuitFigure(el, {onPick})` renders the skier static (orthographic front, bind A-pose, skis aimed forward) with a dark band at each mount (radii as mockup `BAND_R`) and a pod coloured ink/orange/grey by `stateOf`; returns `{setStates(map), dispose()}`. Labels are DOM, placed by `layoutLabels`.
- Page as mockup `p-sensors`: figure | selected sensor (Y/X/Z now, status, `Open in Graphs ›` → `#/graphs?s=<sid>`) and Link (angle packets/s, IMU notifies/s, suit frame, frames per packet in warn when < 0.9).

- [ ] **Step 1: Failing tests:** `stateOf`; `layoutLabels` puts sid 10 (`L upper arm`, wearer's left) in the right column and keeps 50 px gaps.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat: Sensors`.

### Task 8: Calibrate

**Files:** `app/src/pages/Calibrate.jsx`, `app/src/stage/poses.js`; Test `app/src/stage/poses.test.js`

**Interfaces:** `aimBone(bones: Map, name, child, dirWorld: THREE.Vector3)` (rotate so the child lies along `dirWorld`), `posed(template, 'tpose'|'forward') -> THREE.Object3D` (arms and forearms aimed sideways level / forward level; skis aimed forward). Page as mockup `p-cal`: Steps (1 put on all 13 sensors, 2 start calibration on the watch, 3 T-pose hold 3 s, 4 arms forward hold 3 s, 5 check with a squat), two static figures (T-pose front; arms forward at yaw −0.75 rad), and which sensors are sending (from `sensors`, no calibrated state).

- [ ] **Step 1: Failing test:** `aimBone` on a two-bone chain pointing down, aimed at +X, puts the child at +X (within 1e-6).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat: Calibrate`.

### Task 9: Graphs

**Files:** `app/src/pages/Graphs.jsx`, `app/src/trace.js`; Test `app/src/trace.test.js`

**Interfaces:** `wrap180(v)`; `segments(points: [[t, v]]) -> [[[t, v], …], …]` (splits where consecutive wrapped values jump more than 180°, so no line crosses the chart at the wrap); `GROUPS = {all:[1..13], trunk:[1], arms:[8..13], legs:[2..7]}`. Page as mockup `p-graphs`: group seg, per-sensor chips (offline dashed), Y/X/Z toggles, window 10/30/60 s, Pause; one canvas card per chosen sensor drawn from `store.history` at 5 Hz; default group Arms; `#/graphs?s=<sid>` preselects one sensor.

- [ ] **Step 1: Failing tests:** `wrap180(505.5) === 145.5`, `wrap180(-516.7) ≈ -156.7`; `segments([[0,170],[1,-170]])` has 2 segments.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat: Graphs`.

### Task 10: SD card

**Files:** `app/src/pages/SdCard.jsx`; Test `app/src/pages/SdCard.test.jsx`

Layout as mockup `p-sd`: folder tree from `store.files` (root `/sdcard/Syntrak_records` requested on open via `list_dir`; a folder loads on click; `20410611`-style names stay as sent), selected file panel (remark from `select`, 200-char counter, `Save remark`), `Download` (`{cmd:'download', path}`), `Delete` with a confirm dialog (`{cmd:'delete', path, dir}`), Downloads list from `store.downloads` (progress bar, status). Disabled with `Connect a suit first` when not connected.

- [ ] **Step 1: Failing test:** opening the page while connected sends `list_dir` for the root; clicking folder `20261106` sends `list_dir` for `/sdcard/Syntrak_records/20261106`; Delete asks before sending.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Real suit:** browse, download one file while switching to Live and back; it completes. **Step 6: Commit** `feat: SD card`.

### Task 11: Log and Settings

**Files:** `app/src/pages/Log.jsx`, `app/src/pages/Settings.jsx`; Test `app/src/pages/Log.test.jsx`

Log as mockup `p-log`: source filter (All, Suit, Files, Firmware, Warnings, Debug → `suit/files/firmware/warn/debug`), search, Pause (stops following, keeps collecting), Clear, Export .txt (download of the visible lines), Debug log switch (`{cmd:'debug_log', on}`), session counts. Settings: angle display Raw/Wrapped (stored in `localStorage` key `suit.angles`, read by Graphs and Sensors), download folder (`{cmd:'set_download_dir', path}` via a text field; shows `downloads.dir`).

- [ ] **Step 1: Failing test:** filter `Warnings` shows only `warn` lines; search narrows by substring; toggling Debug sends `{cmd:'debug_log', on:true}`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat: Log and Settings`.

### Task 12: Tauri starts the backend

**Files:** Modify `app/src-tauri/` (add `tauri-plugin-shell`, capability allowing `../.venv/bin/python` with args `-m backend`), `app/src/backendProcess.js`; Test `app/src/backendProcess.test.js`

**Interfaces:** `ensureBackend({probe, spawn}) -> Promise<'running'|'started'|'failed'>`: if `probe()` (a WebSocket open within 800 ms) succeeds → `running`; else `spawn()` (plugin-shell `Command.create` with cwd = repo root) and probe every 500 ms up to 10 s → `started`/`failed`. The spawned child is killed on window close. Outside Tauri (`npm run dev` in a browser) it only probes.

- [ ] **Step 1: Failing tests:** probe ok → `running`, no spawn; probe fails then succeeds after spawn → `started`; never succeeds → `failed` after the timeout (fake timers).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: On the Mac:** with no backend running, `npm run app` → the chip goes from `Backend · not running` to `Suit · not connected`; Connect → scan → connect → Live shows the skier following the suit; closing the window stops the backend (`lsof -iTCP:8765` empty).
- [ ] **Step 6: Commit** `feat: Tauri starts and stops the backend`.
