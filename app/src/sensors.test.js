import { describe, it, expect } from 'vitest';
import { stateOf, restartText, layoutLabels, MOUNT, NAMES, LABEL_GAP } from './sensors.js';

describe('sensors', () => {
  it('state from the backend sensor entry', () => {
    expect(stateOf({ online: true, rate: 20 })).toBe('live');
    expect(stateOf({ online: true, rate: 2 })).toBe('stale');
    expect(stateOf({ online: false, rate: 0 })).toBe('off');
    expect(stateOf(undefined)).toBe('off');
  });

  it('says how often a sensor restarted and when', () => {
    const at = new Date(2026, 11, 28, 14, 49, 2) / 1000;
    expect(restartText({ restarts: 3, restarted_at: at })).toBe('3 times, last 14:49:02');
    expect(restartText({ restarts: 1, restarted_at: at })).toBe('once, at 14:49:02');
    expect(restartText({ restarts: 1, likely: 2, restarted_at: at })).toBe('once + 2 likely, last 14:49:02');
    expect(restartText({ restarts: 0, likely: 5, restarted_at: at })).toBe('5 likely, last 14:49:02');
    expect([restartText({ restarts: 0, restarted_at: null }), restartText(undefined)]).toEqual([null, null]);
  });

  it('every sensor has a mount on the rig and a name', () => {
    for (let sid = 1; sid <= 13; sid++) {
      expect(MOUNT[sid]).toBeTruthy();
      expect(NAMES[sid]).toBeTruthy();
    }
    expect(NAMES[10]).toBe('L upper arm');
  });

  it("labels: the wearer's right side in the left column, gaps kept, sorted by height", () => {
    // figure faces the viewer: the wearer's left (anatomical +x) is on screen right
    const pts = [{ sid: 10, x: 600, y: 200 }, { sid: 11, x: 300, y: 200 }, { sid: 8, x: 560, y: 190 }, { sid: 12, x: 640, y: 300 }];
    const out = layoutLabels(pts, 900);
    const col = (sid) => out.find((l) => l.sid === sid).side;
    expect(col(10)).toBe('right');
    expect(col(11)).toBe('left');
    const right = out.filter((l) => l.side === 'right').sort((a, b) => a.y - b.y);
    expect(right.map((l) => l.sid)).toEqual([8, 10, 12]);
    for (let i = 1; i < right.length; i++) expect(right[i].y - right[i - 1].y).toBeGreaterThanOrEqual(LABEL_GAP);
  });
});
