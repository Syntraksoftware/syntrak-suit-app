import { describe, it, expect } from 'vitest';
import { segments, GROUPS, series } from './trace.js';

describe('trace', () => {
  it('splits a line where the wrapped value jumps across ±180, so nothing crosses the chart', () => {
    const s = segments([[0, 170], [1, 179], [2, -179], [3, -170]]);
    expect(s).toEqual([[[0, 170], [1, 179]], [[2, -179], [3, -170]]]);
    expect(segments([[0, 10], [1, 20]])).toEqual([[[0, 10], [1, 20]]]);
    expect(segments([])).toEqual([]);
  });

  it('series takes one axis from history, inside the window, wrapped unless raw', () => {
    const h = [[0, 505.5, 1, 2], [5, 10, 1, 2], [9, 20, 1, 2]];
    expect(series(h, 0, 9, 10, 'wrapped')).toEqual([[0, 145.5], [5, 10], [9, 20]]);
    expect(series(h, 0, 9, 5, 'wrapped')).toEqual([[5, 10], [9, 20]]);
    expect(series(h, 0, 9, 10, 'raw')[0]).toEqual([0, 505.5]);
  });

  it('groups', () => {
    expect(GROUPS.arms).toEqual([8, 9, 10, 11, 12, 13]);
    expect(GROUPS.legs).toEqual([2, 3, 4, 5, 6, 7]);
    expect(GROUPS.trunk).toEqual([1]);
    expect(GROUPS.all).toHaveLength(13);
  });

  // The vertical spike at the start of S9 / S11 in now-graphs.png. The wrap jump is not the cause: a sample that
  // lands across ±180 is split off. What is drawn is a run of real samples that settle within ~0.1 s of the first
  // pose message (all 13 sensors start there), so the line the canvas draws is the data itself.
  it('start-of-trace: a wrap jump on the first sample is split, a settling run is drawn as it came', () => {
    const wrapFirst = series([[0, 190, 0, 0], [0.05, -157, 0, 0], [0.1, -157, 0, 0]], 0, 0.1, 10);
    expect(wrapFirst.map((p) => p[1])).toEqual([-170, -157, -157]);          // 190 folds to -170: no jump at all
    expect(segments(series([[0, 179, 0, 0], [0.05, -179, 0, 0]], 0, 0.05, 10))).toHaveLength(2);
    const settle = series([[0, 0, 0, -60], [0.05, 0, 0, 20], [0.1, 0, 0, 147], [0.15, 0, 0, 147]], 2, 0.15, 10);
    expect(segments(settle)).toEqual([settle]);                              // each step under 180: one line, as sent
    expect(settle.slice(1).every(([, v]) => Math.abs(v) <= 180)).toBe(true);
  });
});
