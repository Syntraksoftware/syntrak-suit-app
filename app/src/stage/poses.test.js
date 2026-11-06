import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { aimBone } from './poses.js';
import { wrap180 } from '../sensors.js';

describe('aimBone', () => {
  it('turns a bone so its child lies along the given world direction', () => {
    const root = new THREE.Bone(), arm = new THREE.Bone(), hand = new THREE.Bone();
    root.name = 'root'; arm.name = 'arm'; hand.name = 'hand';
    root.add(arm); arm.add(hand);
    arm.position.set(0.2, 1.4, 0);
    hand.position.set(0, -0.5, 0);                  // hangs straight down
    root.rotation.y = 0.3;                          // a turned parent must not matter
    root.updateMatrixWorld(true);
    const bones = new Map([['root', root], ['arm', arm], ['hand', hand]]);
    aimBone(bones, 'arm', 'hand', new THREE.Vector3(1, 0, 0));
    root.updateMatrixWorld(true);
    const dir = hand.getWorldPosition(new THREE.Vector3()).sub(arm.getWorldPosition(new THREE.Vector3())).normalize();
    expect(dir.x).toBeCloseTo(1, 6);
    expect(dir.y).toBeCloseTo(0, 6);
    expect(dir.z).toBeCloseTo(0, 6);
  });
});

describe('wrap180', () => {
  it('folds unwrapped Euler angles into ±180°', () => {
    expect(wrap180(505.5)).toBeCloseTo(145.5);
    expect(wrap180(-516.7)).toBeCloseTo(-156.7);
    expect(wrap180(180)).toBeCloseTo(-180);
    expect(wrap180(-20)).toBeCloseTo(-20);
  });
});
