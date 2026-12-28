// The rail: tabs in order, grouped as in the approved mockup. Settings sits at the bottom.
export const ROUTES = [
  { key: 'connect', group: 'SUIT', glyph: '●', label: 'Connect' },
  { key: 'live', group: 'SUIT', glyph: '◐', label: 'Live' },
  { key: 'calibrate', group: 'SUIT', glyph: '◎', label: 'Calibrate' },
  { key: 'sensors', group: 'SUIT', glyph: '◫', label: 'Sensors' },
  { key: 'graphs', group: 'SUIT', glyph: '∿', label: 'Graphs' },
  { key: 'solver', group: 'SUIT', glyph: '✦', label: 'Our solver' },
  { key: 'sd', group: 'RECORDINGS', glyph: '▤', label: 'SD card' },
  { key: 'log', group: 'APP', glyph: '≡', label: 'Log' },
  { key: 'settings', group: 'APP', glyph: '⚙', label: 'Settings', bottom: true },
];
const GROUP_TITLE = { SUIT: 'Suit', RECORDINGS: 'Recordings', APP: 'App' };
export const DEFAULT_ROUTE = 'connect';

export function crumb(key) {
  const r = ROUTES.find((x) => x.key === key) ?? ROUTES[0];
  return [GROUP_TITLE[r.group], r.label];
}

// "#/graphs?s=10" → { key: 'graphs', params: URLSearchParams('s=10') }
export function parseHash(hash) {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const key = ROUTES.some((r) => r.key === path) ? path : DEFAULT_ROUTE;
  return { key, params: new URLSearchParams(query) };
}
