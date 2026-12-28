// SD card listing, one row per recording (backend/files/service.py groups its files). The suit names each day's folder YYYYMMDD. Show it as a date, newest first; a date
// in the future means the suit's clock wasn't synced when it recorded. Recordings newest first.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function folderInfo(name, today = new Date()) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(name);
  if (!m) return { label: name, future: false };
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return { label: `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`, future: d > today };
}

// dated folders newest first, then future-dated ones (clock not synced: not really newest), then the rest
export function sortFolders(items, today = new Date()) {
  const rank = (n) => (!/^\d{8}$/.test(n) ? 2 : folderInfo(n, today).future ? 1 : 0);
  return [...items].sort((a, b) => rank(a.name) - rank(b.name) || (rank(a.name) < 2 ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name)));
}
export const sortRecs = (items) => [...items].sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));

/** '143329' → '14:33:29'; a calibration, '20261222_143237' → '22 Dec 14:32:37'; anything else as it is */
export function recLabel(stem) {
  const m = /^(?:\d{4}(\d\d)(\d\d)_)?(\d\d)(\d\d)(\d\d)$/.exec(stem);
  return m ? `${m[1] ? `${+m[2]} ${MONTHS[m[1] - 1]} ` : ''}${m[3]}:${m[4]}:${m[5]}` : stem;
}

export const isSaved = (item, task) => (task ? task.status === 'completed' : item.saved);

export function fmtBytes(n) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`;
}

/** How much of the whole recording is here; null when not known yet. */
export const pctOf = (t) => (t.done == null ? null : Math.round(100 * t.done));

/** 45 → '45 s left', 130 → '3 min left' */
export const leftText = (s) => (s < 90 ? `${Math.max(1, s)} s left` : `${Math.ceil(s / 60)} min left`);

/** One line for a recording being saved (backend downloads message task). Over Bluetooth the sizes are of one file. */
export function taskText(t) {
  const file = t.file && t.files > 1 ? ` · file ${t.file} of ${t.files}` : '';
  if (t.status === 'completed') return t.total ? `Saved · ${fmtBytes(t.total)}` : 'Saved';
  if (t.status === 'failed') return `${t.error ? `Failed · ${t.error}` : t.done ? `Failed at ${pctOf(t)}%` : 'Failed · the suit sent nothing'}${file}`;
  if (t.status === 'paused') return (t.total ? `Paused · ${fmtBytes(t.received)} of ${fmtBytes(t.total)}` : 'Paused') + file;
  if (t.status === 'pending') return 'Waiting its turn';
  if (!t.total) return 'Waiting for the suit…';
  return `${fmtBytes(t.received)} of ${fmtBytes(t.total)}${file}${t.left_s ? ` · ${leftText(t.left_s)}` : ''}`;
}

/** One line for how a saved recording's solve went (backend/files/solver.py). */
export function solveText(r) {
  if (r.status === 'solving') return 'Solving…';
  if (r.status === 'queued') return 'Waiting to be solved';
  if (r.status === 'failed') return `Not solved · ${r.error}`;
  if (r.status === 'unsolved') return 'Not solved yet';
  return `Solved ${r.solution === 'pod' ? "from the pods' own angles, no raw data" : 'from the raw data'} · ${r.solution}`;
}

/** The save of a recording, by its path on the card. */
export const taskFor = (tasks, remote) => [...(tasks ?? [])].reverse().find((t) => t.remote === remote);
