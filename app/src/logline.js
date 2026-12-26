// An error line from the backend, said for a person: what happened, and what to do. The log keeps the original line.
import { NAMES } from './sensors.js';

const REFUSED = {
  busy: 'It is doing something else. Wait a moment, then try again.',
  'not now': "It can't do that in its present state.",
  'SD card problem': 'Check that the SD card is in the watch.',
  'not supported by this hub': "This watch's firmware does not have this function.",
  'bad parameters': 'The watch did not accept the details that were sent.',
};
const RULES = [       // first match wins
  [/^Command error, ignored: /, () => ["The app sent a request its backend couldn't use",
    'The backend may be an older version. Close every Syntrak Suit window, then open this app again.']],
  [/^Couldn't connect: .*not found/, () => ["Couldn't find the suit", 'Check that the watch is on and near this Mac, then scan again.']],
  [/^Couldn't connect: /, () => ["Couldn't connect to the suit", 'Check that the watch is on and near this Mac, then try again.']],
  [/^The hub refused Cancel calibration: not now$/, () => ['Nothing to cancel', 'No calibration was running on the watch.']],
  [/^The hub refused (.+): (.+)$/, (m) => [`The watch refused: ${m[1]}`, REFUSED[m[2]]]],
];

const span = (s) => (s < 60 ? `${Math.round(s * 10) / 10} s` : s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);
const when = (at) => { const d = new Date(at); return `${d.toLocaleDateString('sv-SE')} ${d.toLocaleTimeString('en-GB', { hour12: false })}.${String(d.getMilliseconds()).padStart(3, '0')}`; };

/** What an opened row shows: [label, text] pairs. l.detail comes from backend/hub.py _detail; only what is known is listed. */
export function facts(l, before) {
  const d = l.detail ?? {}, out = [], add = (k, v) => v != null && v !== '' && out.push([k, String(v)]);
  add('Time', l.at && when(l.at));
  if (l.n > 1) add('Repeated', `${l.n} times${l.first ? `, first at ${when(l.first)}` : ''}`);
  if (before?.at && l.at) add('After the line above', span(Math.max(0, ((l.first ?? l.at) - before.at) / 1000)));
  add('Original message', d.raw);
  if (d.address) {
    add('Suit', [d.suit, d.fw, d.address].filter(Boolean).join(' · '));
    add('Connected for', d.linked_s != null && span(d.linked_s));
    add('Recording', d.recording ? 'yes' : 'no');
    add('Sensors sending', d.pods?.length ? `${d.pods.length} of 13: ${d.pods.map((i) => `${i} ${NAMES[i]}`).join(', ')}` : 'none');
    add('Last sensor data', d.data_age_s != null && `${span(d.data_age_s)} before`);
    add('Suit frame', d.frame);
  } else if (l.detail) add('Suit', 'not connected');
  return out;
}

/** {title, next}, or null for a line with no plainer wording */
export function explain(line) {
  for (const [re, say] of RULES) {
    const m = re.exec(line);
    if (m) { const [title, next] = say(m); return { title, next }; }
  }
  return null;
}
