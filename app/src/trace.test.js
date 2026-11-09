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
});
