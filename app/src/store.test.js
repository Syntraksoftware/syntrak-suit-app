import { describe, it, expect } from 'vitest';
import { reduce, initial, LOG_MAX, HISTORY_S } from './store.js';

const pose = (t, frame, angles) => ({ type: 'pose', frame, bones: { Hips: [1, 0, 0, 0] }, angles, _t: t });

describe('store', () => {
  it('log caps at 2000, newest last', () => {
    let s = initial();
    for (let i = 0; i < LOG_MAX + 5; i++) s = reduce(s, { type: 'log', source: 'suit', line: `l${i}` });
    expect(s.log.length).toBe(LOG_MAX);
    expect(s.log.at(-1).line).toBe(`l${LOG_MAX + 4}`);
  });

  it('pose keeps the previous one with receive times', () => {
    let s = reduce(initial(), pose(1.0, 10, { 1: [1, 2, 3] }));
    s = reduce(s, pose(1.05, 11, { 1: [2, 2, 3] }));
    expect(s.pose.cur.frame).toBe(11);
    expect(s.pose.prev.frame).toBe(10);
    expect(s.pose.tCur).toBe(1.05);
    expect(s.pose.tPrev).toBe(1.0);
  });

  it(`history keeps ${HISTORY_S} s per sensor, raw values`, () => {
    let s = initial();
    s = reduce(s, pose(0, 600, { 10: [505.5, 0, 0] }));
    s = reduce(s, pose(HISTORY_S + 1, 600 + 61 * 60, { 10: [1, 2, 3] }));
    expect(s.history['10']).toEqual([[HISTORY_S + 1, 1, 2, 3]]);   // the old point fell out
    s = reduce(s, pose(HISTORY_S + 2, 600 + 62 * 60, { 10: [505.5, 0, 0] }));
    expect(s.history['10'].at(-1)).toEqual([HISTORY_S + 2, 505.5, 0, 0]);   // not wrapped here
  });

  it('a disconnect clears pose, sensors and history', () => {
    let s = reduce(initial(), pose(1, 1, { 1: [0, 0, 0] }));
    s = reduce(s, { type: 'sensors', link: {}, sensors: {} });
    s = reduce(s, { type: 'state', connected: false, devices: [], scanning: false, device: null, recording: false });
    expect(s.pose).toBeNull();
    expect(s.sensors).toBeNull();
    expect(s.history).toEqual({});
  });

  it('link down clears the pose and marks up false', () => {
    let s = reduce(reduce(initial(), { type: 'link', up: true }), pose(1, 1, {}));
    s = reduce(s, { type: 'link', up: false });
    expect(s.up).toBe(false);
    expect(s.pose).toBeNull();
  });

  it('link down also drops the connection: the pages must not think a suit is there', () => {
    let s = reduce(reduce(initial(), { type: 'link', up: true }), { type: 'state', connected: true, address: 'A' });
    s = reduce(s, { type: 'link', up: false });
    expect(s.state?.connected).toBeFalsy();
  });

  it('a log line keeps the wall-clock time it arrived', () => {
    const s = reduce(initial(), { type: 'log', source: 'suit', line: 'hi', _at: 1793975000000 });
    expect(s.log[0]).toEqual({ source: 'suit', line: 'hi', at: 1793975000000 });
  });

  it('the same line again right after is counted on one row, not repeated', () => {
    let s = initial();
    for (const at of [1, 2, 3]) s = reduce(s, { type: 'log', source: 'warn', line: 'Connection failed: timeout', _at: at });
    s = reduce(s, { type: 'log', source: 'suit', line: 'Scanning for suits…', _at: 4 });
    expect(s.log).toEqual([
      { source: 'warn', line: 'Connection failed: timeout', at: 3, n: 3 },
      { source: 'suit', line: 'Scanning for suits…', at: 4 },
    ]);
  });

  it('files, remark and downloads are kept by path / latest', () => {
    let s = reduce(initial(), { type: 'files', path: '/sdcard/Syntrak_records', items: [{ name: '20261106', type: 'dir' }] });
    s = reduce(s, { type: 'remark', path: '/a.bvh', text: 'hi' });
    s = reduce(s, { type: 'downloads', dir: '/x', tasks: [] });
    expect(s.files['/sdcard/Syntrak_records'][0].name).toBe('20261106');
    expect(s.remark).toEqual({ path: '/a.bvh', text: 'hi' });
    expect(s.downloads.dir).toBe('/x');
  });
});

describe('store: recording clock and error count', () => {
  const st = (o) => ({ type: 'state', connected: true, recording: false, ...o });
  it('recSince starts at the state message time, holds while recording, clears on stop and on disconnect', () => {
    let s = reduce(initial(), st({ recording: true, _at: 5000 }));
    expect(s.recSince).toBe(5000);
    s = reduce(s, st({ recording: true, _at: 9000 }));
    expect(s.recSince).toBe(5000);
    expect(reduce(s, st({ recording: false })).recSince).toBeNull();
    expect(reduce(s, st({ connected: false, recording: true })).recSince).toBeNull();
    expect(reduce(s, { type: 'link', up: false }).recSince).toBeNull();
  });
  it('recSince falls back to now without _at', () => {
    const before = Date.now();
    expect(reduce(initial(), st({ recording: true })).recSince).toBeGreaterThanOrEqual(before);
  });
  it('errors counts warn rows, repeats again; log_seen catches errorsSeen up', () => {
    const log = (source, line) => ({ type: 'log', source, line, _at: 1 });
    let s = reduce(initial(), log('suit', 'hi'));
    expect(s.errors).toBe(0);
    s = reduce(s, log('warn', 'bad'));
    s = reduce(s, log('warn', 'bad'));        // folds into one row ×2, still counts
    s = reduce(s, log('warn', 'worse'));
    expect(s.log.filter((l) => l.source === 'warn')).toHaveLength(2);
    expect(s.errors).toBe(3);
    expect(s.errorsSeen).toBe(0);
    s = reduce(s, { type: 'log_seen' });
    expect(s.errorsSeen).toBe(3);
    expect(reduce(s, log('warn', 'again')).errors - s.errorsSeen).toBe(1);
  });

  // Found with the live backend: the page's first messages are processed in one go (the page is still
  // loading), so they share one receive time. History stamped by arrival drew every value of that first
  // second on one x, a vertical tick at the start of each trace.
  it('history is timed by the suit frame counter, so messages that arrive in a burst keep their spacing', () => {
    let s = initial();
    for (let k = 0; k < 8; k++) s = reduce(s, pose(5.0, 15331 + 3 * k, { 11: [k, k, 400 + k * 10] }));   // 8 samples, one receive time
    s = reduce(s, pose(5.1, 15331 + 3 * 8 + 3, { 11: [8, 8, 480] }));                               // then live: one every 50 ms
    const ts = s.history['11'].map((p) => p[0]);
    expect(new Set(ts).size).toBe(9);                                  // no two samples on one x
    for (let k = 1; k < ts.length - 1; k++) expect(ts[k] - ts[k - 1]).toBeCloseTo(0.05, 3);
    expect(ts[7]).toBeCloseTo(5.0, 3);                                 // the burst ends at its receive time
    expect(s.pose.tCur).toBe(5.1);                                     // pose still carries the receive time
  });

  it('without a frame counter (older firmware) history uses the receive time', () => {
    let s = reduce(initial(), { type: 'pose', angles: { 1: [0, 0, 0] }, _t: 2 });
    s = reduce(s, { type: 'pose', angles: { 1: [1, 0, 0] }, _t: 2.05 });
    expect(s.history['1'].map((p) => p[0])).toEqual([2, 2.05]);
  });

  it('a suit counter that restarts re-anchors instead of drawing backwards', () => {
    let s = reduce(initial(), pose(1, 6000, { 1: [0, 0, 0] }));
    s = reduce(s, pose(1.05, 3, { 1: [1, 0, 0] }));
    expect(s.history['1'].map((p) => p[0])).toEqual([1, 1.05]);
  });
});
