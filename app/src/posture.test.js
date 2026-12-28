import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { posture, LEGS } from './posture.js';

const q = (axis, deg) => { const r = new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg)); return [r.w, r.x, r.y, r.z]; };
const X = new THREE.Vector3(1, 0, 0);
const ALL = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);

describe('posture', () => {
  it('straight legs: knees 0, no lean, hips 75 cm above the ankles', () => {
    const p = posture({}, ALL);
    expect(p.kneeL).toBeCloseTo(0);
    expect(p.kneeR).toBeCloseTo(0);
    expect(p.lean).toBeCloseTo(0);
    expect(p.hipCm).toBeCloseTo(75);
  });

  it('a shin bent 90° gives a 90° knee and lowers the hips', () => {
    const p = posture({ Shin_L: q(X, -90), Shin_R: q(X, -90) }, ALL);
    expect(p.kneeL).toBeCloseTo(90);
    expect(p.kneeR).toBeCloseTo(90);
    expect(p.hipCm).toBeCloseTo(41);           // thigh 36 + hip 5; the shin is now level
  });

  it('a spine tilted 30° forward leans 30°', () => {
    expect(posture({ Spine: q(X, 30) }, ALL).lean).toBeCloseTo(30);
    expect(posture({ Spine: q(X, -10) }, ALL).lean).toBeCloseTo(-10);   // leaning back is negative
  });

  it('leg sensors off: knees and hip height are unknown, lean still known', () => {
    const p = posture({}, new Set([1, 8, 9, 10, 11, 12, 13]));      // today's suit: S2–S7 off
    expect(p.kneeL).toBeNull();
    expect(p.kneeR).toBeNull();
    expect(p.hipCm).toBeNull();
    expect(p.lean).toBeCloseTo(0);
    expect(posture({}, new Set()).lean).toBeNull();
    expect(LEGS).toEqual([2, 3, 4, 5, 6, 7]);
  });
});
