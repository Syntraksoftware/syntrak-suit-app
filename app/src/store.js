// Everything the pages read, built by reduce() from backend messages (backend/hub.py, backend/files/service.py)
// plus {type:'link', up}. Pure: tests drive it directly. _t on a message = receive time in seconds (link.js).
export const LOG_MAX = 2000;
export const HISTORY_S = 60;

export const initial = () => ({
  up: false, state: null, sensors: null, pose: null, log: [], history: {}, clock: null,
  files: {}, remark: null, downloads: null, notices: [],
  recSince: null, errors: 0, errorsSeen: 0,   // recording clock start (ms) · error rows received · errors counted when Log was last on screen
});

const suitGone = (s) => ({ ...s, pose: null, sensors: null, history: {}, clock: null, recSince: null });

// History is timed by the suit's own frame counter (60 Hz), not by when the page got the message. Messages
// that pile up (page loading, a busy moment) arrive in one go with the same receive time; stamped by arrival
// they all land on one x and the trace draws a vertical line through every value in between.
// clock.o = receive time minus frame time, kept at the fastest delivery seen (lowest = least delayed).
const FRAME_HZ = 60, SNAP_S = 0.02, LAG_S = 1;
function sampleClock(clock, t, frame) {
  if (!Number.isFinite(frame)) return { clock: null, shift: 0, ht: t };    // older firmware sends no frame: arrival time
  const f = frame / FRAME_HZ;
  if (!clock || f < clock.f) return { clock: { o: t - f, f }, shift: 0, ht: t };   // first message, or the suit's counter restarted
  const d = t - f - clock.o;
  if (d > LAG_S) return { clock: { o: t - f, f }, shift: 0, ht: t };       // the stream stalled or drifted: new points land on now, old ones stay
  const shift = d < -SNAP_S ? d : 0;                                       // a faster delivery: points stamped from a slower one move back
  const o = clock.o + shift;
  return { clock: { o, f }, shift, ht: f + o };
}

// Toasts: a backend {type:'notice'}, or a download that just finished. 'dismiss' (from the app) drops one.
const NOTICES_MAX = 3;
function notify(s, tone, text) {
  const id = (s.notices.at(-1)?.id ?? 0) + 1;
  return { ...s, notices: [...s.notices, { id, tone, text }].slice(-NOTICES_MAX) };
}
const fileName = (remote) => remote.split('/').pop();

export function reduce(s, m) {
  switch (m.type) {
    case 'link':
      // backend gone = suit gone too: keep the last state for the device list, but not "connected"
      return m.up ? { ...s, up: true } : { ...suitGone(s), up: false, state: s.state && { ...s.state, connected: false } };
    case 'state':
      if (!m.connected) return { ...suitGone(s), state: m };
      // the suit doesn't send elapsed time: the clock starts when we see recording turn on
      return { ...s, state: m, recSince: m.recording ? (s.recSince ?? m._at ?? Date.now()) : null };
    case 'sensors':
      return { ...s, sensors: m };
    case 'pose': {
      const t = m._t ?? 0, history = { ...s.history };
      const { clock, shift, ht } = sampleClock(s.clock, t, m.frame);
      if (shift) for (const sid of Object.keys(history)) history[sid] = history[sid].map((p) => [p[0] + shift, p[1], p[2], p[3]]);
      for (const [sid, [y, x, z]] of Object.entries(m.angles ?? {})) {
        const h = (history[sid] ?? []).filter(([tt]) => ht - tt <= HISTORY_S);
        h.push([ht, y, x, z]);
        history[sid] = h;
      }
      return { ...s, pose: { cur: m, prev: s.pose?.cur ?? m, tCur: t, tPrev: s.pose?.tCur ?? t }, history, clock };
    }
    case 'log': {
      const errors = s.errors + (m.source === 'warn' ? 1 : 0);
      const last = s.log[s.log.length - 1];
      if (last && last.source === m.source && last.line === m.line) {   // same line again: count it on one row
        return { ...s, errors, log: [...s.log.slice(0, -1), { ...last, at: m._at, n: (last.n ?? 1) + 1 }] };
      }
      const log = s.log.length >= LOG_MAX ? s.log.slice(s.log.length - LOG_MAX + 1) : s.log.slice();
      log.push({ source: m.source, line: m.line, at: m._at });
      return { ...s, errors, log };
    }
    case 'log_seen':
      return { ...s, errorsSeen: s.errors };
    case 'files':
      return { ...s, files: { ...s.files, [m.path]: m.items } };
    case 'remark':
      return { ...s, remark: { path: m.path, text: m.text } };
    case 'downloads': {
      // tasks only ever get appended (a retry is a new task), so the same index is the same download
      if (!s.downloads) return { ...s, downloads: m };      // first sight (app just opened): old downloads aren't news
      const before = s.downloads.tasks ?? [];
      let next = { ...s, downloads: m };
      (m.tasks ?? []).forEach((t, i) => {
        if (before[i] && before[i].status === t.status) return;
        if (t.status === 'completed') next = notify(next, 'ok', `Saved ${fileName(t.remote)}`);
        if (t.status === 'failed') next = notify(next, 'bad', `Download failed: ${fileName(t.remote)}`);
      });
      return next;
    }
    case 'notice':
      return notify(s, m.tone === 'bad' ? 'bad' : 'ok', m.text);
    case 'dismiss':
      return { ...s, notices: s.notices.filter((n) => n.id !== m.id) };
    default:
      return s;
  }
}
