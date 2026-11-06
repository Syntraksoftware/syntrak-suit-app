// Skiing stance figures from a backend pose (local rotations by our bone names), on the same proxy rig
// the stage uses. A figure is null when the sensors it needs aren't sending: never a made-up number.
//   kneeL/kneeR  degrees between thigh and shin (0 = straight)
//   lean         degrees the trunk tips forward from vertical (+ forward, the figure faces +z)
//   hipCm        hips above the lower ankle, cm (75 standing; drops in a squat)
import * as THREE from 'three';
import { buildProxy, applyPose } from './stage/proxy.js';

export const LEGS = [2, 3, 4, 5, 6, 7];
const NEED = { kneeL: [4, 6], kneeR: [5, 7], hipCm: LEGS, lean: [1] };

const rig = buildProxy(), bone = (n) => rig.getBoneByName(n);
const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const axis = (name, v, out) => out.copy(v).applyQuaternion(bone(name).getWorldQuaternion(_q));
const y = (name) => bone(name).getWorldPosition(_a).y;
const deg = THREE.MathUtils.radToDeg;

export function posture(bones, online) {
  const pose = { bones };
  applyPose(rig, pose, pose, 1);
  rig.bones[0].updateMatrixWorld(true);
  const has = (k) => NEED[k].every((sid) => online.has(sid));
  const knee = (side) => deg(axis(`${side}UpperLeg`, DOWN, _a).angleTo(axis(`${side}LowerLeg`, DOWN, _b)));
  const up = axis('Spine', UP, _b).clone();
  return {
    kneeL: has('kneeL') ? knee('Left') : null,
    kneeR: has('kneeR') ? knee('Right') : null,
    lean: has('lean') ? deg(Math.atan2(up.z, up.y)) : null,
    hipCm: has('hipCm') ? (y('Hips') - Math.min(y('LeftFoot'), y('RightFoot'))) * 100 : null,
  };
}
