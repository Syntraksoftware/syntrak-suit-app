// Our 13 sensors: where each one is strapped on the Telos skier's rig, what it's called, its state,
// and where its label goes in the two-column layout on the Sensors tab.
import { Euler, Quaternion } from 'three';

// rig bone, next bone, how far along (the strap sits part-way down the limb). Rig names: character.js BONE_MAP.
export const MOUNT = {
  1: ['Hips', 'Spine02', 0.6], 2: ['LeftUpLeg', 'LeftLeg', 0.12], 3: ['RightUpLeg', 'RightLeg', 0.12],
  4: ['LeftUpLeg', 'LeftLeg', 0.55], 5: ['RightUpLeg', 'RightLeg', 0.55], 6: ['LeftLeg', 'LeftFoot', 0.5],
  7: ['RightLeg', 'RightFoot', 0.5], 8: ['LeftShoulder', 'LeftArm', 0.7], 9: ['RightShoulder', 'RightArm', 0.7],
  10: ['LeftArm', 'LeftForeArm', 0.45], 11: ['RightArm', 'RightForeArm', 0.45],
  12: ['LeftForeArm', 'LeftHand', 0.55], 13: ['RightForeArm', 'RightHand', 0.55],
};
export const NAMES = {
  1: 'Waist', 2: 'L hip', 3: 'R hip', 4: 'L thigh', 5: 'R thigh', 6: 'L shin', 7: 'R shin',
  8: 'L shoulder', 9: 'R shoulder', 10: 'L upper arm', 11: 'R upper arm', 12: 'L forearm', 13: 'R forearm',
};
// the strap's radius on the rig (m), so it reads as a band round the limb
export const BAND_R = { 1: 0.155, 2: 0.088, 3: 0.088, 4: 0.078, 5: 0.078, 6: 0.058, 7: 0.058, 10: 0.052, 11: 0.052, 12: 0.044, 13: 0.044 };

const WEARER_RIGHT = new Set([3, 5, 7, 9, 11, 13]);
export const LABEL_GAP = 50;
export const LABEL_W = 136;
const MIN_RATE = 5;       // a sensor sends ~20/s; under this it is stale

/** The suit sends Euler angles unwrapped (505.5° happens); fold them into [-180, 180). */
export const wrap180 = (v) => ((((v + 180) % 360) + 360) % 360) - 180;

/** Settings → angle display: 'wrapped' (default) or 'raw'. Read where angles are shown. */
export function angleMode() {
  try { return localStorage.getItem('suit.angles') === 'raw' ? 'raw' : 'wrapped'; } catch { return 'wrapped'; }
}
export const showAngle = (v) => (angleMode() === 'raw' ? v : wrap180(v));

/** A sensor's own angles from its quaternion (z up): [turn about the vertical, tip, roll], deg. Needs no T-pose, unlike the watch's joint angles. */
export function ownAngles([w, x, y, z]) {
  const e = new Euler().setFromQuaternion(new Quaternion(x, z, -y, w), 'YXZ');
  return [e.y, e.x, e.z].map((r) => (r * 180) / Math.PI);
}

/** live / stale / off from the backend's per-sensor entry {online, rate, ...}. */
export function stateOf(s) {
  if (!s?.online) return 'off';
  return s.rate >= MIN_RATE ? 'live' : 'stale';
}

/** '3 times, last 14:49:02', '3 times + 2 likely, last …' or '2 likely, last …' since the suit was connected, else null. */
export function restartText(s) {
  if (!s?.restarts && !s?.likely) return null;
  const at = new Date(s.restarted_at * 1000).toLocaleTimeString('en-GB', { hour12: false });
  if (s.restarts === 1 && !s.likely) return `once, at ${at}`;
  return `${[s.restarts && (s.restarts === 1 ? 'once' : `${s.restarts} times`), s.likely && `${s.likely} likely`].filter(Boolean).join(' + ')}, last ${at}`;
}

/** A pod answers the watch's 60 Hz sync; while it also sends gyro and accelerometer (recording) it drops to 20 (hub-os can_link.h). */
export const wantHz = (p) => (p.raw > 0 ? 20 : 60);
/** off / warn / ok: under 90 % of what it should send is a weak connection. */
export const linkTone = (p) => (!p?.hz ? 'off' : p.hz < 0.9 * wantHz(p) ? 'warn' : 'ok');
/** Watch to computer: the watch passes each sensor it hears on at 20 Hz (hub-os hub.c ANGLE_PERIOD_MS); Bluetooth comes in bursts, so 15. */
export const bleTone = (p) => (!p?.hz ? 'off' : p.hz < 15 ? 'warn' : 'ok');

/** Two columns, the figure facing the viewer: the wearer's right side on the left, sorted by height, min LABEL_GAP apart. */
export function layoutLabels(points, width) {
  const out = [];
  for (const side of ['left', 'right']) {
    let last = -Infinity;
    points
      .filter((p) => (side === 'left') === WEARER_RIGHT.has(p.sid))
      .sort((a, b) => a.y - b.y)
      .forEach((p) => {
        const y = Math.max(p.y, last + LABEL_GAP);
        last = y;
        out.push({ sid: p.sid, side, x: side === 'left' ? 14 : width - LABEL_W - 14, y, px: p.x, py: p.y });
      });
  }
  return out;
}
