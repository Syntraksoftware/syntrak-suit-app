# Suit app: the rail shows the suit's state, and the seven other tabs reach Live's bar

**Spec (approved in conversation, 2026-11-09):** `docs/superpowers/mockups/2026-11-09-suit-app/syntrakview-seven-tabs.html`
(sections 01–08 and "+"). Live, already built (commit c95e410), is the reference for how a finished tab looks:
`app/src/pages/Live.jsx`, `docs/superpowers/mockups/2026-11-09-suit-app/syntrakview-live-aesthetic.html`.
The "now" screenshots of each tab sit next to the mockup (`now-*.png`).

## Global Constraints

1. **A panel stays only if it answers a question you'd ask on that tab.** No decorative or filler widgets. Never
   invent a number: a missing value reads `·` or says why (e.g. `· needs legs`, `Not connected`).
2. **Look:** Telos's `app/src/ui.css` is a copy of Telos and is **never edited**. All styling goes in
   `app/src/suit.css`, using only the existing tokens (`--ink --text --muted --faint --line --line-strong --sunken
   --panel --bg --ok --warn --bad --est --dev --flat --sel --dev-bg --est-bg --shadow`). No new colours, except
   lighter variants needed for legibility on the selected (ink) rail item, written as `color-mix` of a token or
   white. Spacing in new/changed CSS snaps to 4 / 8 / 12 / 16 / 24 px.
3. **Building blocks:** use `app/src/ui.jsx` (`Fig`, `Tag`, `Seg`, `Big`, `Row`, `Empty`, `onlineSet`). Empty states
   use `Empty` (class `.blank`), with one line on why and one action. Panels in a side column must not be squeezed:
   `flex: none` on the panels, the column scrolls (see `.live-side` in `suit.css`).
4. **Honesty about calibration:** the suit never reports calibration, so nothing in the app may show it as done or
   green.
5. **Do not change the SD card download progress UI** (`.dl`, `.pct`, `.dlh`, `.dlt`, the Pause/Resume button and
   the Downloads panel's behaviour in `pages/SdCard.jsx`). The person said it works perfectly; keep it as is.
6. **Tests:** frontend `cd app && npx vitest run`; backend `.venv/bin/python -m pytest backend/tests -q` from the
   repo root. Both must stay green. Update a test only when the approved design changes what it asserts; say so
   in the report.
7. **Git:** commit only the files you changed, by name (`git add <paths>`). Never `git add -A` or `.`:
   `backend/tests/test_pose.py` and `skeleton_qt3d_view.py` carry the person's own uncommitted work and must not
   be committed or modified. End each commit message with
   `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
8. **Copy:** plain English, sentence case, no jargon, no exclamation marks. Short.

### Task 1: The rail shows the suit's state (mockup section 08)

**Files:** create `app/src/shell/railStatus.js` + `app/src/shell/railStatus.test.js`; modify
`app/src/shell/Shell.jsx`, `app/src/store.js`, `app/src/App.jsx`, `app/src/pages/Live.jsx`, `app/src/suit.css`,
and their tests where needed.

Each rail item's glyph becomes a live signal drawn from data the app already has. A pure function
`railStatus(s, now = Date.now())` takes the store snapshot and returns, per route key, `{ tone, pulse, badge, glyph }`:
`tone` is one of `'ok' | 'warn' | 'bad' | 'est' | 'off' | null` (null = the normal grey), `pulse` a boolean,
`badge` a short string or null shown at the right of the item, `glyph` the character to draw (default: the route's
own glyph from `routes.js`).

Rules (`connected = up && state.connected`; `off = 13 - onlineSet(sensors).size`; `hz = sensors.link.angle_hz`):

| Item | State → tone / pulse / badge |
|---|---|
| Connect | backend down (`!up`) → `bad`, badge `Backend off` · `state.lost` and not `gave_up` → `warn`, pulse, badge `Reconnecting` · `state.lost.gave_up` → `warn`, badge `Lost` · `state.scanning` → `warn`, pulse, badge `Scanning` · connected → `ok`, glyph `●` · otherwise → `off`, glyph `○` |
| Live | not connected → `off` · recording → `bad`, pulse, glyph `●`, badge `REC m:ss` (elapsed since recording started) · `hz > 0` → `ok`, pulse, glyph `●`, badge `` `${Math.round(hz)} Hz` `` · connected but `hz` is 0 or no sensors message yet → `warn`, badge `No data` |
| Calibrate | connected and `off > 0` → `warn`, badge `` `${off} off` `` · connected otherwise → null · not connected → `off`. **Never `ok`.** |
| Sensors | not connected → `off` · `off > 0` → `warn`, badge `` `${13 - off}/13` `` · all on → null, badge `13/13` |
| Graphs, Settings | null, no badge, always |
| SD card | a task `downloading` → `est`, badge its percent (`Math.round(100 * received / total)` + `%`, or `…` without a total; the first downloading task) · else the latest task per file (`taskFor` in `sdfiles.js`) includes a `failed` one → `warn`, badge `Failed` · else null |
| Log | unseen errors `n > 0` → `bad`, badge `` `${n} error${n === 1 ? '' : 's'}` `` · else null |

Supporting state in `store.js`:
- `recSince`: epoch ms when recording turned on — set from the `state` message's `_at` (fall back to `Date.now()`)
  on the transition from not recording to recording, cleared when recording stops or the suit disconnects.
  `pages/Live.jsx` must switch its `● REC m:ss` clock to `recSince` (remove its local `since` ref) so the rail and
  the stage show the same time.
- `errors`: count of log rows received with `source === 'warn'` (a repeat folded into an existing row with `×n`
  counts again); `errorsSeen`: the value of `errors` when the Log tab was last on screen. A new action
  `{ type: 'log_seen' }` sets `errorsSeen = errors`. In `App.jsx`, dispatch it (via `dispatch` from `useSuit.js`)
  whenever the Log tab is on screen and `errors` changes. Unseen = `errors - errorsSeen`.

Drawing (`Shell.jsx`, `suit.css`): the glyph `<b>` gets the tone's colour (`ok → --ok`, `warn → --warn`, `bad → --bad`,
`est → --est`, `off → --line-strong`); a pulse is a ring that grows and fades from the glyph (CSS `::after`, ~1.4 s,
`ease-out`, infinite) and is removed under `prefers-reduced-motion: reduce`. The badge uses the existing `.v` slot
style, coloured like the tone (null tone → `--faint`). On the selected item (ink background), colours must stay
legible (lighter variants). `Shell` reads the store itself through `useSuit`; keep the `title` tooltips with the
number keys. Give the badge and glyph an accessible meaning: the item's `aria-label` reads e.g. `Live, 20 Hz`.

Tests: `railStatus.test.js` covers every row of the table, including "Calibrate is never ok" with all 13 on, and
the `REC m:ss` text from a fixed `now`. Store tests for `recSince`, `errors`/`errorsSeen`/`log_seen`.

### Task 2: Connect — once connected, one clear card and the next step (mockup section 01)

**Files:** `app/src/pages/Connect.jsx`, `app/src/pages/Connect.test.jsx`, `app/src/suit.css`.

Before connecting, the page works as today (nearby suits list, live steps, This suit). **Once connected**, it
becomes two columns:
- Left column: a `CONNECTED` panel (`ti` `GEN1`) with the connected suit row (name + address + `Connected` tag), a
  row of three figures — `BATTERY` (%), `SENSORS` (`n/13`), `LINK` (angle packets `/s`, one decimal) — and
  buttons `Go to Live ›` (primary, `go('live')`), `Calibrate` (`go('calibrate')`) and `Disconnect` (right-aligned,
  sends `disconnect`). Under it, a native `<details>` **Connection details** (summary shows
  `5 of 5 steps · 4 channels`) holding the existing steps list, the channel table and the "Slower link on Mac"
  note, unchanged in content. Below, a `THIS SUIT` panel: Hardware, Firmware, Recording.
- Right column: `ON THE SD CARD` (`ti` `NEWEST FIRST`): the root folders of `/sdcard/Syntrak_records`, newest
  first, using `folderInfo` / `sortFolders` from `sdfiles.js` (the same labels and "clock wasn't synced" tag as the SD
  tab), up to 6 rows, each row's count from `files[path]` if already listed (else nothing). Clicking a row or the
  footer `Open SD card ›` goes to `sd`. While `files[ROOT]` is missing, show `Reading the SD card…`. When the page
  is connected and `files[ROOT]` is missing, send `{ cmd: 'list_dir', path: ROOT }` once (import `ROOT` from
  `pages/SdCard.jsx`).
The sub-bar keeps the `Connected` tag and `macOS · CoreBluetooth` tag; while connected it shows only `Scan again`
(Disconnect moves into the card). Panels must fill the height sensibly: no large empty area at the bottom on a
1440×860 window.

Tests: connected view shows the card, `Go to Live ›` navigates, details are inside `<details>`, the SD panel lists
folders from a store with `files[ROOT]`, and `list_dir` is sent once when missing. Disconnected view unchanged
(existing tests keep passing).

### Task 3: Graphs — one way to pick sensors, three cards across (mockup section 02)

**Files:** `app/src/pages/Graphs.jsx`, `app/src/trace.js` (+ its test if one exists, else create
`app/src/trace.test.js`), `app/src/suit.css`, Graphs tests (create `pages/Graphs.test.jsx` if none).

- Remove the separate chip row under the sub-bar (`.chips`, which wraps onto two lines). Move the sensor chips
  into the sub-bar, right after the group switch, as compact chips labelled by number only (`S1` … `S13`, the full
  name in `title` and `aria-label`), on one line, using the `chip2` look scaled down (on / off / dashed-when-offline
  as today). Clicking a chip toggles it as today; the group switch sets the chosen set as today. (The mockup's
  `+ S1` / `+ S2–S7` drawing is replaced by this: same idea, simpler, one control row.)
- Cards: grid `repeat(auto-fill, minmax(360px, 1fr))`, trace canvas height 160px, so six cards fit on a
  1440×860 window without scrolling. The y axis stays ±180 (±540 raw).
- **Investigate the vertical spike at the start of a trace** (seen on S9 and S11 in `now-graphs.png`): find the
  cause in `series` / `segments` / `Trace` and fix it if it's a drawing artefact (e.g. a wrap jump not split into a
  new segment, or a first point at a stale value). Add a test reproducing it. If it's real data, leave it and say so
  in the report.

### Task 4: Calibrate — the poses get the room (mockup section 03)

**Files:** `app/src/pages/Calibrate.jsx`, `app/src/pages/Calibrate.test.jsx`, `app/src/stage/poses.js`,
`app/src/suit.css`.

- Remove the fourth `SENSORS` column. Grid becomes `300px minmax(0, 1fr) minmax(0, 1fr)`.
- Step 1 ("Put on all 13 sensors"): when connected and some sensors are off, its text is replaced by a warning line
  naming them (`S6 L shin is off. Switch it on.`; two or more: `S4 L thigh and S6 L shin are off.`; more than three:
  `4 sensors are off: S4, S5, S6, S7.`) in `--warn`. Names from `NAMES` in `sensors.js`.
- Pose figures framed closer so each figure fills most of its card's height (adjust the orthographic camera in
  `staticFigure` in `poses.js`; only Calibrate uses it). Check it still frames well on a 1024px-wide window
  (the app's `minWidth`).
- The orange "On the watch" note and the sub-bar tags stay.

### Task 5: Polish pass — Sensors, SD card, Log, Settings (mockup sections 04–07 and "+")

**Files:** `app/src/pages/Sensors.jsx`, `app/src/pages/SdCard.jsx`, `app/src/pages/Log.jsx`,
`app/src/pages/Settings.jsx`, their tests, `app/src/suit.css`, `app/package.json` (read only, for the version).

- **Sensors:** remove the `LINK` panel (Live's Capture panel now shows it). The picked sensor's panel shows Y / X / Z
  as three `Big` figures (labels coloured `--est`, `--dev`, `--muted`; values via `showAngle`, one decimal, `°`),
  then rows State (`moving · 20/s`, `still · 20/s` or `off`), Status byte, and a footer link `Open in Graphs ›`.
- **SD card:** when not connected, replace the `ON THE SUIT` tree panel with an `Empty` card (glyph `▤`, title
  `The SD card is on the suit`, text `Connect the suit to see its recordings and download them. Downloads you've
  started carry on.`, action `Open Connect` → `go('connect')`), centred in the tree's area. Hide the selection panel
  while disconnected. **Keep the Downloads panel exactly as it is** (Global Constraint 5) and visible whenever it has
  tasks. Connected view unchanged.
- **Log:** the empty log shows `Empty` (glyph `≡`, title `Nothing logged yet`, text `Lines appear here as the backend
  and the suit talk: connects, files, firmware messages, errors.`, no action) centred in the log panel. Merge the two
  side panels into one `SESSION` panel: Lines, Errors, Firmware messages, a rule, then the debug log checkbox and its
  hint.
- **Settings:** remove the empty `<div className="sub" />`. About: Suit and Hardware read `Not connected` (in the
  faint `k` tone) when there's no suit; add an `App` row with the version from `app/package.json` (import it in
  Vite: `import pkg from '../../package.json'`). Downloads: a `Saving to` row showing the current folder
  (`downloads.dir`, or `·`), then the existing input and button with the button relabelled `Change`.
- Snap any remaining off-scale spacing in the CSS rules these four pages use (in `suit.css` only) to 4/8/12/16/24.
