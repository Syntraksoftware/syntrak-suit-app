// What each rail item says about the suit, from the store alone. Pure: { tone, pulse, badge, glyph } per route key.
// tone: 'ok' | 'warn' | 'bad' | 'est' | 'off' | null (null = the normal grey).
import { ROUTES } from './routes.js';
import { onlineSet } from '../ui.jsx';
import { taskFor } from '../sdfiles.js';

const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const quiet = { tone: null, pulse: false, badge: null };

export function railStatus(s, now = Date.now()) {
  const { up, state, sensors } = s, lost = state?.lost;
  const connected = !!(up && state?.connected);
  const off = 13 - onlineSet(sensors).size, hz = sensors?.link?.angle_hz ?? 0;
  const out = Object.fromEntries(ROUTES.map((r) => [r.key, { ...quiet, glyph: r.glyph }]));
  const set = (key, v) => { out[key] = { ...out[key], ...v }; };

  if (!up) set('connect', { tone: 'bad', badge: 'Backend off' });
  else if (lost && !lost.gave_up) set('connect', { tone: 'warn', pulse: true, badge: 'Reconnecting' });
  else if (lost) set('connect', { tone: 'warn', badge: 'Lost' });
  else if (state?.scanning) set('connect', { tone: 'warn', pulse: true, badge: 'Scanning' });
  else if (connected) set('connect', { tone: 'ok', glyph: '●' });
  else set('connect', { tone: 'off', glyph: '○' });

  if (!connected) { set('live', { tone: 'off' }); set('calibrate', { tone: 'off' }); set('sensors', { tone: 'off' }); }
  else {
    if (state.recording) set('live', { tone: 'bad', pulse: true, glyph: '●', badge: s.recSince == null ? 'REC' : `REC ${clock(now - s.recSince)}` });   // no start seen: no number
    else if (hz > 0) set('live', { tone: 'ok', pulse: true, glyph: '●', badge: `${Math.round(hz)} Hz` });
    else set('live', { tone: 'warn', badge: 'No data' });
    // calibration is never reported by the suit, so this item is never green
    // no sensors message yet: the count is unknown, so say nothing rather than invent one
    if (!sensors) set('sensors', { badge: '·' });
    else {
      if (off > 0) set('calibrate', { tone: 'warn', badge: `${off} off` });
      set('sensors', off > 0 ? { tone: 'warn', badge: `${13 - off}/13` } : { badge: '13/13' });
    }
    if (s.cal?.step) set('live', { pulse: true, badge: `Step ${s.cal.step}/3` });   // hub-os calibrating; red still says recording
  }

  const tasks = s.downloads?.tasks ?? [];
  const dl = tasks.find((t) => t.status === 'downloading');
  if (dl) set('sd', { tone: 'est', badge: dl.total ? `${Math.round((100 * dl.received) / dl.total)}%` : '…' });
  else if ([...new Set(tasks.map((t) => t.remote))].some((r) => taskFor(tasks, r).status === 'failed')) set('sd', { tone: 'warn', badge: 'Failed' });

  const n = (s.errors ?? 0) - (s.errorsSeen ?? 0);
  if (n > 0) set('log', { tone: 'bad', badge: `${n} error${n === 1 ? '' : 's'}` });
  return out;
}
