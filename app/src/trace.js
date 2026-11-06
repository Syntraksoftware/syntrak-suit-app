// Angle traces for Graphs: pick one axis out of the store's history, wrap it, split it where it wraps.
import { wrap180 } from './sensors.js';

export const GROUPS = { all: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], trunk: [1], arms: [8, 9, 10, 11, 12, 13], legs: [2, 3, 4, 5, 6, 7] };

/** history [[t, y, x, z]] → [[t, v]] for axis (0 = Y, 1 = X, 2 = Z) over the last `win` seconds up to `now`. */
export function series(history, axis, now, win, mode = 'wrapped') {
  return (history ?? []).filter(([t]) => now - t <= win).map((p) => [p[0], mode === 'raw' ? p[axis + 1] : wrap180(p[axis + 1])]);
}

/** Split a line wherever consecutive values jump more than 180° (the ±180 wrap), so no line crosses the chart. */
export function segments(points) {
  const out = [];
  let cur = [];
  for (const p of points) {
    if (cur.length && Math.abs(p[1] - cur[cur.length - 1][1]) > 180) { out.push(cur); cur = []; }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}
