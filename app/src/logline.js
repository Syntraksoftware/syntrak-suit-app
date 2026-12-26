// An error line from the backend, said for a person: what happened, and what to do. The log keeps the original line.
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

/** {title, next}, or null for a line with no plainer wording */
export function explain(line) {
  for (const [re, say] of RULES) {
    const m = re.exec(line);
    if (m) { const [title, next] = say(m); return { title, next }; }
  }
  return null;
}
