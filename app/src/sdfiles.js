// SD card listing: the suit names each day's folder YYYYMMDD. Show it as a date, newest first; a date
// in the future means the suit's clock wasn't synced when it recorded. Files in natural order (2 before 10).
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
export const sortFiles = (items) => [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

export function fmtBytes(n) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`;
}

const pct = (t) => Math.round((100 * t.received) / t.total);

/** One line for a download (backend downloads message task). */
export function taskText(t) {
  if (t.status === 'completed') return `Saved · ${fmtBytes(t.total)}`;
  if (t.status === 'failed') return t.received ? `Failed at ${pct(t)}%` : 'Failed · the suit sent nothing';
  if (t.status === 'paused') return t.total ? `Paused · ${fmtBytes(t.received)} of ${fmtBytes(t.total)}` : 'Paused';
  if (!t.total) return 'Waiting for the suit…';
  return `${fmtBytes(t.received)} of ${fmtBytes(t.total)} · ${pct(t)}%`;
}

/** The newest download task for a remote path (a retry adds a new task). */
export const taskFor = (tasks, remote) => [...(tasks ?? [])].reverse().find((t) => t.remote === remote);
