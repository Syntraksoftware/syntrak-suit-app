# Syntrak Suit app: design

Date: 2026-11-06 · Branch: `feat/algo-test` · Owner: Matthew · Algorithm owner: Leo

## Why

SyntrakView (PyQt6 + Qt3D) works, but it looks like old-era software. Investors are the
audience that matters in the next 2 to 4 weeks, and the pitch is: **the avatar moves exactly
like me, in real time, with no cameras, and it captures skiing posture (squat, forward lean)
accurately.** A restyle of PyQt was tried and still looked "almost Telos". So the suit side gets
a new app built the way Telos is built, so it looks like Telos and can later merge into it.

The same app also serves research: calibration, per-sensor health, live angle traces, logs.

## Goals

1. Real-time avatar that follows the wearer, driven by the suit over BLE, at the suit's rate
   (20 Hz today), smooth on screen.
2. **Squat and forward lean read correctly on screen.** Squat means the hips drop with the legs
   and the feet stay on the ground. This is the headline demo. The pose itself comes from the
   algorithm, which is not accurate yet in the PyQt app; **Matthew and Leo own the algorithm**.
   This project owns showing it well (retargeting, feet on the ground, views) and must not
   depend on the algorithm being finished.
3. Telos's look, exactly: Telos `src/ui.css` tokens, its frame (rail, 52px topbar with
   breadcrumb and suit chip, sub-bar), Inter Tight, and the Telos rigged skier.
4. Research views: calibration flow, sensor health, live graphs, raw log.
5. Keep Leo's pose algorithm in Python, untouched, and keep the PyQt app runnable while the
   new app is built (Leo tunes the algorithm in it).

## Non-goals (for now)

- **Jump.** The suit sends only rotations, no acceleration, so the app can't know when the
  wearer leaves the ground. Skiing is mostly squat and forward lean; jump is out.
- **Library** (playing downloaded BVH files on this Mac). Later.
- Merging into Telos. Built to make that easy later, not done now.
- Changing Leo's algorithm (`skeleton_qt3d_view.py`, `_update_poses`), or any firmware.
  Algorithm accuracy is Matthew and Leo's work, in parallel.
- Driving calibration from the app. **Calibration is done on the watch** (the suit's hardware);
  the Calibrate tab is instructions only, for now.
- A packaged installer for the demo (see Constraints).

## Anti-goals (a failure even if it technically works)

- Showing invented data. Anything the suit doesn't send is marked, never faked. Calibration
  status in particular is never shown as done unless the suit says so.
- Laggy or jittery animation in front of investors (the PyQt app lagged from logging; the
  new app must not repeat it).
- Looking like the old software.

## Decided

**Architecture (Matthew's call):** Python backend, Tauri frontend.

- **Backend, Python:** BLE (bleak), the packet protocol and reassembler, the file commands,
  and Leo's pose algorithm. It is the only thing that talks to the suit.
- **Frontend, Tauri 2 + React 19 + Vite + three.js**, structured like Telos: `ui.css` tokens,
  AppShell / Rail / Topbar, plain JS (no TypeScript, no lint), tests beside what they test.

**Left and right are true, not mirrored (Matthew's call).** The wearer's left arm moves the
skier's left arm. With the skier facing the audience in Front view and the wearer facing the
audience too, they match; Side, Top and Free views are then correct as well. Today
`update_angles` swaps left and right sensors (S2↔S3 … S12↔S13) for a mirror picture; the
backend's pose adapter undoes that mirror on the way out (how is the builder's call: swap the
sides and reflect, without editing Leo's file).

**Avatar:** the Telos rigged skier (`public/skier/Meshy_AI_Downhill_Skier_Rigged_biped…fbx`
and its texture), not SyntrakView's STL blocks.

**Tabs** (rail groups as in the approved mockup, `.superpowers/brainstorm/…/content/tabs-v6.html`):

| Rail | Tab | What it is |
|---|---|---|
| SUIT | **Connect** | Scan (5 s, names starting "Syntrak"), the found suits, connect/disconnect; the connection steps (found, connected, channels read, listening on 2011/2012, ready for commands on 2013); this suit's hardware, firmware, battery, recording; the 4 channels and what each is for (2014 marked unused). Note that the fast connection-interval request is Windows-only. |
| | **Live** | The skier, full rate. View switch: Front, Side, Top, Free (drag), Front + Side split. Display switch: Skier, Skeleton (bones and joint dots), Both. Posture panel: knee bend L/R, hip height, forward lean (marked unavailable when the leg sensors are off). Suit panel: battery, n/13 online. Sub-bar: offline count, a "Calibrate on the watch" reminder, rate, Sync time, Start/Stop recording. |
| | **Calibrate** | **Instructions only:** calibration is started and done on the watch. Steps: put on all 13 sensors; start calibration on the watch; T-pose, hold 3 s; arms forward and level, hold 3 s; check with a squat (the skier should squat with you). Two pose images rendered from our skier (T-pose front; arms forward, three-quarter view, skis parallel). Which sensors are on (from the data). No "calibrated" indicator: the suit doesn't report it (CAL_VALID is 0), so the app says "calibrate on the watch" instead of showing a state it can't know. |
| | **Sensors** | Our skier, static, A-pose, front, with our 13 straps drawn at their real positions (band + pod coloured by state: ink sending, orange sending but stale, grey off) and labels in two columns with leader lines (wearer's right side on the left). Click a label to select; the selected sensor's angles, status and "Open in Graphs". Link panel: angle packets/s, IMU notifies/s, suit frame, frames per packet. |
| | **Graphs** | One trace card per chosen sensor (Y/X/Z, wrapped ±180°). Choose by chips (each sensor; offline ones dashed) or a group (All, Trunk, Arms, Legs). Axis toggles, window 10/30/60 s, Pause. |
| RECORDINGS | **SD card** | Today's file manager: folder tree on the suit, lazy folder load, download with progress and resume, delete file/folder, remarks (200 chars). Downloads keep going when you switch tabs. |
| APP | **Log** | The system log as its own tab: filter (All, Suit, Files, Firmware, Warnings, Debug), search, Pause, Clear, Export .txt; capped (2000 lines). The Debug log switch (angle_log.txt and per-frame lines, off by default) lives here. |
| | **Settings** | Angle display (raw or wrapped), download folder. (Avatar choice and Virdyn remap left out: the skier is the only avatar, and Virdyn remap only affects BVH playback, which is the deferred Library. Builder's call.) |

**Sensor positions on the skier** (the rig's bone names, from Telos `character.js` BONE_MAP):
S1 waist Hips→Spine02 · S2/S3 top of Left/RightUpLeg · S4/S5 UpLeg→Leg middle · S6/S7 Leg→Foot
middle · S8/S9 Shoulder→Arm · S10/S11 Arm→ForeArm middle · S12/S13 ForeArm→Hand middle.

## Constraints

- **Leo's algorithm stays where it is and stays untouched.** It lives inside the Qt3D widget
  (`Qt3DSkeletonWidget._update_poses`), which writes each bone's rotation into Qt3D transforms.
  It runs without a window (shown by the existing offscreen smoke test). The backend uses it as a
  pose engine: feed `update_angles`, call `_update_poses`, read each bone's
  `joint_transform.rotation()`. No copy of the math, so Leo's tuning reaches the new app at once.
  Extracting it into a pure module is later work, with Leo.
- **The demo runs on Matthew's Mac.** macOS is built and tested first; Windows (Leo's machine)
  must keep working for the PyQt app and is the second target for the new app.
- **Both platforms.** Matthew is on macOS, Leo on Windows. macOS needs the command write
  `response=True` (already fixed); Windows-only calls stay guarded.
- **Rate:** angle packets arrive at 20 Hz; the frontend interpolates (slerp) to the display
  rate. Panels refresh at 2 to 5 Hz, only the 3D runs at full rate.
- **Firmware gaps** (shown honestly in the UI, raised with Leo): calibration happens on the
  watch and the suit doesn't report whether it's done (CAL_VALID is 0 on every sensor), so no
  tab shows a calibrated/not-calibrated state; the Live sub-bar tag reads "Calibrate on the
  watch" instead. The suit frame counter advances ~0.71 per packet. Euler
  angles arrive unwrapped (beyond ±180°).
- Timeline: 2 to 4 weeks to an investor-ready build.
- UI copy follows Telos: no em dashes (use `·` or a colon), data as figures, the brand logo
  PNG never typed out.

## Restructure first

Before any new screen, the repo is reorganised so the backend can be built and tested on its
own and the PyQt app keeps running:

```
SyntrakView/
  backend/            Python package: the only code that talks to the suit
    ble/              BleManager, reassembler, packet parsers (moved from the root)
    files/            file commands, download manager
    pose/             adapter around Leo's Qt3DSkeletonWidget (headless pose engine)
    server            local WebSocket server: suit state, poses, logs out; commands in
  app/                Tauri 2 + React + Vite + three.js frontend, Telos structure
  ui/                 PyQt UI (kept, imports from backend/)
  skeleton_qt3d_view.py, bvh_player.py   Leo's files, unmoved
  main.py             PyQt entry, unchanged behaviour
```

The PyQt app is re-pointed at `backend/` and must behave exactly as before; it is the
regression check for the move.

Each moved module leaves a one-line re-export at its old root path (e.g. `ble_manager.py` →
`from backend.ble.manager import *`), so Leo's imports, his Windows PyQt runs and his open
branches keep working whatever he edits during the move. (Builder's call.)

## Left to the builder

- The backend↔frontend link (a local WebSocket with JSON messages is the expected shape;
  binary frames for poses if JSON is too slow) and its message schema.
- How the Python backend ships inside Tauri (sidecar binary, e.g. PyInstaller) and how it is
  started and stopped with the app. Not on the demo's critical path: for the demo the app may
  run from the repo on the Mac (backend + `tauri dev`, or a Mac build that starts the backend
  from the repo's venv). Packaging comes after the screens. (Builder's call, since the demo
  setup only fixed the machine.)
- Retargeting our 19-bone skeleton onto the skier. Telos `character.js` already retargets a
  BVH skeleton onto the same rig (rest-pose alignment, FOLLOW_PARENT); reusing that by
  presenting our pose as a BVH-like skeleton is the expected route.
- Keeping the feet on the ground in a squat (lowest foot to the floor each frame).
- Pre-rendering the static figures (Sensors, Calibrate) to PNG so those tabs don't wait on the
  46 MB model.
- Tests: Telos style (page tests act on what a person sees, WebGL faked), Python tests for the
  backend; the reassembler self-check stays.
