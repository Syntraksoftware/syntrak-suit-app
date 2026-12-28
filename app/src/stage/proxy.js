// The proxy rig: a THREE.Skeleton shaped like Leo's skeleton (skeleton_qt3d_view.BONES) but named the way
// Telos character.js expects a BVH skeleton, so Telos retargets it onto the skier unchanged.
//
// Frame (backend/pose/engine.py contract): +y up, the figure faces +z, its anatomical left is +x.
// The backend sends local rotations keyed by our anatomical names (UpperArm_L = the wearer's left).
// Rest = identity everywhere: arms and legs hang straight down, as in Leo's skeleton.
//
// character.update() solves each skier bone against its parent's pair, so the proxy also carries the
// skier bones Leo's skeleton has no joint for (Spine1, Spine3, shoulders, toes). They stay at identity,
// which keeps every world rotation exactly what Leo's widget computes (arms hang off the spine there).
// Only our solver sends shoulders (backend/live.py lift_shoulders: up, down, forward, back).
import * as THREE from 'three';

const NECK_Y = 0.28;               // Spine → Neck in Leo's skeleton, split over Spine1, Spine3, Neck
const SEG = NECK_Y / 3;

// name, ours (backend bone it copies, or null = always identity), parent, offset [x,y,z] for the LEFT side
const CENTRE = [
  { name: 'Hips', ours: 'Hips', parent: null, offset: [0, 0.83, 0] },
  { name: 'Pelvis', ours: 'Pelvis', parent: 'Hips', offset: [0, 0, 0] },
  { name: 'Spine', ours: 'Spine', parent: 'Hips', offset: [0, 0.05, 0] },
  { name: 'Spine1', ours: null, parent: 'Spine', offset: [0, SEG, 0] },
  { name: 'Spine3', ours: null, parent: 'Spine1', offset: [0, SEG, 0] },
  { name: 'Neck', ours: 'Neck', parent: 'Spine3', offset: [0, SEG, 0] },
  { name: 'Head', ours: 'Head', parent: 'Neck', offset: [0, 0.06, 0] },
];
const SIDE = [
  { name: 'Shoulder', ours: 'Shoulder', parent: 'Spine3', offset: [0.065, SEG, 0] },
  { name: 'UpperArm', ours: 'UpperArm', parent: 'Shoulder', offset: [0.065, 0, 0] },
  { name: 'LowerArm', ours: 'ForeArm', parent: 'UpperArm', offset: [0, -0.24, 0] },
  { name: 'Hand', ours: 'Hand', parent: 'LowerArm', offset: [0, -0.22, 0] },
  { name: 'UpperLeg', ours: 'Thigh', parent: 'Pelvis', offset: [0.06, -0.05, 0] },
  { name: 'LowerLeg', ours: 'Shin', parent: 'UpperLeg', offset: [0, -0.36, 0] },
  { name: 'Foot', ours: 'Foot', parent: 'LowerLeg', offset: [0, -0.34, 0] },
  { name: 'Toe', ours: null, parent: 'Foot', offset: [0, -0.04, 0.12] },   // ball of the foot, ahead (+z)
];
const sided = (side, sign, suffix) => SIDE.map((b) => ({
  name: side + b.name,
  ours: b.ours && `${b.ours}_${suffix}`,
  parent: ['Spine3', 'Pelvis'].includes(b.parent) ? b.parent : side + b.parent,
  offset: [sign * b.offset[0], b.offset[1], b.offset[2]],
}));
export const PROXY = [...CENTRE, ...sided('Left', 1, 'L'), ...sided('Right', -1, 'R')];

export function buildProxy() {
  const byName = new Map();
  for (const row of PROXY) {
    const b = new THREE.Bone();
    b.name = row.name;
    b.position.fromArray(row.offset);
    b.userData.ours = row.ours;
    byName.get(row.parent)?.add(b);
    byName.set(row.name, b);
  }
  return new THREE.Skeleton(PROXY.map((r) => byName.get(r.name)));
}

export const restPose = () => ({ bones: {} });

const _a = new THREE.Quaternion(), _b = new THREE.Quaternion();
const toQ = (wxyz, out) => (wxyz ? out.set(wxyz[1], wxyz[2], wxyz[3], wxyz[0]) : out.identity());

/** Set each proxy bone between prev and cur (backend pose messages, bones {name: [w,x,y,z]}), a in 0..1. */
export function applyPose(skeleton, prev, cur, a) {
  for (const b of skeleton.bones) {
    const ours = b.userData.ours;
    if (!ours) { b.quaternion.identity(); continue; }
    toQ(prev?.bones?.[ours], _a);
    toQ(cur?.bones?.[ours], _b);
    if (_a.dot(_b) < 0) _b.set(-_b.x, -_b.y, -_b.z, -_b.w);       // shortest way round
    b.quaternion.slerpQuaternions(_a, _b, a);
  }
}

// The limbs a pod measures: our bone -> its pod. The rest of the skier hangs off these.
const POD = { Hips: 1, Thigh_L: 4, Thigh_R: 5, Shin_L: 6, Shin_R: 7, UpperArm_L: 10, UpperArm_R: 11, ForeArm_L: 12, ForeArm_R: 13 };

/** Pods whose limb is not measured now, so must not be drawn. Our solver leaves such a bone out of the pose (its own pod
    or one above it is silent); Leo's engine always sends every bone, so there the pod itself is asked. */
export function notMeasured(pose, sensors) {
  if (!pose || pose.calibrated === false) return [];
  return Object.entries(POD).filter(([bone, pod]) => (pose.source === 'ours' ? !pose.bones?.[bone] : sensors?.sensors && !sensors.sensors[pod]?.online))
    .map(([, pod]) => pod);
}
const LIMB = new Map(PROXY.filter((r) => POD[r.ours]).map((r) => [POD[r.ours], r.name]));
/** The same as proxy bone names, for the stage. */
export const hiddenBones = (pods) => new Set(pods.map((p) => LIMB.get(p)));

/** How far to move the figure up so its lowest point (ski base, from character.skiLow) sits at y = 0. */
export function footLift(lowest) {
  return lowest == null ? 0 : -lowest;
}
