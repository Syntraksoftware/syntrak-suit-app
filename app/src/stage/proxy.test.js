import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { PROXY, buildProxy, applyPose, restPose, footLift, notMeasured, hiddenBones } from './proxy.js';

// Telos character.js BONE_MAP keys: the skier's whole chain. update() computes each skier bone
// against its parent's pair, so every one of these must exist in the proxy or the bones below
// it are solved against the wrong reference.
const BONE_MAP_KEYS = ['Hips', 'LeftUpperLeg', 'RightUpperLeg', 'LeftLowerLeg', 'RightLowerLeg', 'LeftFoot', 'RightFoot',
  'LeftToe', 'RightToe', 'Spine', 'Spine1', 'Spine3', 'Neck', 'Head', 'LeftShoulder', 'RightShoulder',
  'LeftUpperArm', 'RightUpperArm', 'LeftLowerArm', 'RightLowerArm', 'LeftHand', 'RightHand'];

const q = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg));
const arr = (qq) => [qq.w, qq.x, qq.y, qq.z];
const Y = new THREE.Vector3(0, 1, 0);

describe('proxy rig', () => {
  it('covers every bone of the skier chain', () => {
    const names = PROXY.map((b) => b.name);
    for (const k of BONE_MAP_KEYS) expect(names).toContain(k);
  });

  it('builds the hierarchy in the table, anatomical left at +x', () => {
    const sk = buildProxy();
    expect(sk.bones.length).toBe(PROXY.length);
    for (const row of PROXY) {
      const b = sk.getBoneByName(row.name);
      if (row.parent) expect(b.parent.name).toBe(row.parent);
      else expect(b.parent).toBeNull();
    }
    sk.bones[0].updateMatrixWorld(true);
    const x = (n) => sk.getBoneByName(n).getWorldPosition(new THREE.Vector3()).x;
    expect(x('LeftUpperArm')).toBeGreaterThan(0);
    expect(x('RightUpperArm')).toBeLessThan(0);
    expect(x('LeftFoot')).toBeGreaterThan(0);
  });

  it('applies backend bones by our names, slerped', () => {
    const sk = buildProxy();
    const prev = restPose(), cur = { bones: { UpperArm_L: arr(q(Y, 90)) } };
    applyPose(sk, prev, cur, 0.5);
    const got = sk.getBoneByName('LeftUpperArm').quaternion;
    expect(got.angleTo(q(Y, 45))).toBeLessThan(1e-6);
    expect(sk.getBoneByName('RightUpperArm').quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
  });

  it('helpers stay at identity whatever the pose says', () => {
    const sk = buildProxy();
    applyPose(sk, restPose(), { bones: { Spine3: arr(q(Y, 60)), Toe_L: arr(q(Y, 60)) } }, 1);
    for (const n of ['Spine3', 'LeftToe']) expect(sk.getBoneByName(n).quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
  });

  it('a shoulder lift from our solver raises the arm; without one the shoulder rests', () => {
    const sk = buildProxy(), y = (n) => { sk.bones[0].updateMatrixWorld(true); return sk.getBoneByName(n).getWorldPosition(new THREE.Vector3()).y; };
    applyPose(sk, restPose(), restPose(), 1);
    const before = y('LeftUpperArm');
    applyPose(sk, restPose(), { bones: { Shoulder_L: arr(q(new THREE.Vector3(0, 0, 1), 20)) } }, 1);
    expect(y('LeftUpperArm') - before).toBeCloseTo(0.065 * Math.sin(Math.PI / 9), 5);
    expect(y('RightUpperArm')).toBeCloseTo(before, 9);
  });

  it('footLift puts the lowest point on the ground', () => {
    expect(footLift(0.12)).toBeCloseTo(-0.12);
    expect(footLift(-0.05)).toBeCloseTo(0.05);
    expect(footLift(null)).toBe(0);
  });
});

describe('limbs with no data', () => {
  const all = { Hips: 1, Thigh_L: 1, Thigh_R: 1, Shin_L: 1, Shin_R: 1, UpperArm_L: 1, UpperArm_R: 1, ForeArm_L: 1, ForeArm_R: 1 };
  it('our solver: a bone left out of the pose is not drawn', () => {
    const { Shin_R, ...bones } = all;
    expect(notMeasured({ source: 'ours', calibrated: true, bones: all }, null)).toEqual([]);
    expect(notMeasured({ source: 'ours', calibrated: true, bones }, null)).toEqual([7]);
    expect([...hiddenBones([7, 12])]).toEqual(['RightLowerLeg', 'LeftLowerArm']);
  });
  it("Leo's engine sends every bone: the pod itself decides", () => {
    const sensors = { sensors: Object.fromEntries([...Array(13)].map((_, i) => [i + 1, { online: i + 1 !== 12 }])) };
    expect(notMeasured({ source: 'leo', bones: all }, sensors)).toEqual([12]);
  });
  it('no suit, or not calibrated: nothing to leave out', () => {
    expect(notMeasured(null, null)).toEqual([]);
    expect(notMeasured({ source: 'ours', calibrated: false, bones: {} }, null)).toEqual([]);
  });
});
