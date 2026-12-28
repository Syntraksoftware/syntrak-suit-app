// Everything the pages read, built by reduce() from backend messages (backend/hub.py, backend/files/service.py)
// plus {type:'link', up}. Pure: tests drive it directly. _t on a message = receive time in seconds (link.js).
export const LOG_MAX = 2000;
export const HISTORY_S = 60;
const BURST_S = 0.010;

export const initial = () => ({
  up: false, state: null, sensors: null, pose: null, livePose: null, log: [], history: {},
  files: {}, remark: null, downloads: null, solves: null, notices: [],
  logSessions: null, logHistory: null,        // saved logs (backend/logbook.py): the list · the one last asked for
  bleRate: [], bleSum: null,                  // [[t, {pod: {hz}}]], watch to computer over Bluetooth, one a second for the last minute · the second under way
  podRate: [],                                // hub-os: [[t, {pod: {hz, raw}}]], pod to watch over CAN, the last minute
  cal: null, calDone: null,                   // hub-os: the live CAL_STATUS (null when the hub stops sending) · the last result it showed
  recSince: null, errors: 0, errorsSeen: 0,   // recording clock start (ms) · error rows received · errors counted when Log was last on screen
});

// the SD listing and remark go too: the next suit (or this one, changed) is asked again. Not one read over the USB cable
const suitGone = (s) => ({ ...s, pose: null, livePose: null, sensors: null, history: {}, podRate: [], bleRate: [], bleSum: null, recSince: null,
  files: s.up && s.downloads?.usb ? s.files : {}, remark: null, cal: null, calDone: null });

// Toasts: a backend {type:'notice'}, or a download that just finished. 'dismiss' (from the app) drops one.
const NOTICES_MAX = 3;
function notify(s, tone, text) {
  const id = (s.notices.at(-1)?.id ?? 0) + 1;
  return { ...s, notices: [...s.notices, { id, tone, text }].slice(-NOTICES_MAX) };
}
const fileName = (remote) => remote.split('/').pop();

/** The sensors message counts packets over 0.2 s, 4 or so: a second's worth makes a steady rate. */
function bleSecond(s, m) {
  const t = m._t ?? 0, was = s.bleSum ?? { t0: t, n: 0, sum: {} }, sum = { ...was.sum };
  for (const [sid, e] of Object.entries(m.sensors ?? {})) sum[sid] = (sum[sid] ?? 0) + (e.rate ?? 0);
  const n = was.n + 1;
  if (t - was.t0 < 0.95) return { bleSum: { t0: was.t0, n, sum } };
  const pods = Object.fromEntries(Object.entries(sum).map(([sid, v]) => [sid, { hz: v / n }]));
  return { bleSum: { t0: t, n: 0, sum: {} }, bleRate: [...s.bleRate.filter(([tt]) => t - tt <= HISTORY_S), [t, pods]] };
}

export function reduce(s, m) {
  switch (m.type) {
    case 'link':
      // backend gone = suit gone too: keep the last state for the device list, but not "connected"
      return m.up ? { ...s, up: true } : { ...suitGone(s), up: false, state: s.state && { ...s.state, connected: false } };
    case 'state':
      if (!m.connected) return { ...suitGone(s), state: m };
    {
      // the suit doesn't send elapsed time: the clock starts only when we see recording turn on, i.e. the last state
      // was connected with the suit's info in (recording arrives with it) and not recording. Already recording at
      // first sight, after a reload or a reconnect: recSince stays null and the app shows plain REC, no number.
      const was = s.state, turnedOn = !!(was?.connected && was.device && !was.recording);
      return { ...s, state: m, recSince: !m.recording ? null : s.recSince ?? (turnedOn ? m._at ?? Date.now() : null) };
    }
    case 'sensors':
      return { ...s, sensors: m, ...bleSecond(s, m) };
    case 'pose': {
      const t = m._t ?? 0, history = { ...s.history };
      for (const [sid, [y, x, z]] of Object.entries(m.angles ?? {})) {
        const h = (history[sid] ?? []).filter(([tt]) => t - tt <= HISTORY_S);
        const last = h.at(-1);
        // a burst delivered at once shares one receive time: keep its newest value, so no two values share one x
        if (last && t - last[0] < BURST_S) h[h.length - 1] = [t, y, x, z]; else h.push([t, y, x, z]);
        history[sid] = h;
      }
      return { ...s, pose: { cur: m, prev: s.pose?.cur ?? m, tCur: t, tPrev: s.pose?.tCur ?? t }, history };
    }
    case 'pod_rate': {
      const t = m._t ?? 0;
      return { ...s, podRate: [...s.podRate.filter(([tt]) => t - tt <= HISTORY_S), [t, m.pods]] };
    }
    case 'live_pose':                           // our own chain (backend/live.py): joint positions, cm
      return { ...s, livePose: m };
    case 'log': {
      const errors = s.errors + (m.source === 'warn' ? 1 : 0);
      const last = s.log[s.log.length - 1];
      if (last && last.source === m.source && last.line === m.line) {   // same line again: count it on one row
        return { ...s, errors, log: [...s.log.slice(0, -1), { ...last, at: m._at, n: (last.n ?? 1) + 1, detail: m.detail }] };
      }
      const log = s.log.length >= LOG_MAX ? s.log.slice(s.log.length - LOG_MAX + 1) : s.log.slice();
      log.push({ source: m.source, line: m.line, at: m._at, first: m._at, detail: m.detail });
      return { ...s, errors, log };
    }
    case 'log_sessions':
      return { ...s, logSessions: m };
    case 'log_history':
      return { ...s, logHistory: m };
    case 'log_seen':
      return { ...s, errorsSeen: s.errors };
    case 'files':
      return { ...s, files: { ...s.files, [m.path]: m.items } };
    case 'remark':
      return { ...s, remark: { path: m.path, text: m.text } };
    case 'downloads': {
      // one task per recording (backend/files/service.py)
      if (!s.downloads) return { ...s, downloads: m };      // first sight (app just opened): old downloads aren't news
      const before = s.downloads.tasks ?? [];
      let next = { ...s, downloads: m };
      (m.tasks ?? []).forEach((t) => {
        if (before.find((b) => b.remote === t.remote)?.status === t.status) return;
        if (t.status === 'completed') next = notify(next, 'ok', `Saved ${fileName(t.remote)}`);
        if (t.status === 'failed') next = notify(next, 'bad', `Couldn't save ${fileName(t.remote)}${t.error ? `: ${t.error}` : ''}`);
      });
      return next;
    }
    case 'solves': {
      // every saved recording and how its solve went (backend/files/solver.py)
      let next = { ...s, solves: m };
      if (s.solves) m.recs.forEach((r) => {
        if (s.solves.recs.find((b) => b.rec === r.rec)?.status !== 'solving') return;
        if (r.status === 'solved') next = notify(next, 'ok', `Solved ${fileName(r.rec)}: ${r.light} light`);
        if (r.status === 'failed') next = notify(next, 'bad', `Couldn't solve ${fileName(r.rec)}: ${r.error}`);
      });
      return next;
    }
    case 'cal':
      return m.gone ? { ...s, cal: null } : { ...s, cal: m, calDone: m.step ? s.calDone : m };
    case 'notice':
      return notify(s, m.tone === 'bad' ? 'bad' : 'ok', m.text);
    case 'dismiss':
      return { ...s, notices: s.notices.filter((n) => n.id !== m.id) };
    default:
      return s;
  }
}
