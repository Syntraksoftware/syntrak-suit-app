// The Sensors tab's still figure: our skier in the bind A-pose (the calibration stance), front on, with our
// 13 straps drawn where they really sit: a dark band round the limb and a pod coloured by the sensor's state.
// onLayout(points, width) gets each pod's screen position so the page can place its labels.
import * as THREE from 'three';
import { skierCopy, bonesOf, staticFigure } from './poses.js';
import { MOUNT, BAND_R } from '../sensors.js';

const COLOUR = { live: 0x131840, stale: 0xb45309, off: 0xd0d3dc };

export async function createSuitFigure(el, { onLayout }) {
  const sk = await skierCopy();
  if (!sk || !el.isConnected) return null;
  const group = new THREE.Group();
  group.add(sk);
  const bones = bonesOf(sk), pods = new Map();
  const band = new THREE.MeshStandardMaterial({ color: 0x23252f, roughness: 0.8, side: THREE.DoubleSide });
  const podGeo = new THREE.BoxGeometry(0.05, 0.05, 0.02);
  for (const [sid, [a, b, t]] of Object.entries(MOUNT)) {
    if (!bones.has(a)) continue;
    const pa = bones.get(a).getWorldPosition(new THREE.Vector3());
    const pb = bones.has(b) ? bones.get(b).getWorldPosition(new THREE.Vector3()) : pa.clone().add(new THREE.Vector3(0, 0.1, 0));
    const holder = new THREE.Group();
    holder.position.copy(pa).lerp(pb, t);
    holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), pb.clone().sub(pa).normalize());
    const r = BAND_R[sid];
    if (r) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.035, 32, 1, true), band);
      ring.rotation.x = Math.PI / 2;
      holder.add(ring);
    }
    const pod = new THREE.Mesh(podGeo, new THREE.MeshBasicMaterial({ color: COLOUR.off, depthTest: false }));
    pod.renderOrder = 5;
    holder.add(pod);
    group.add(holder);
    pods.set(Number(sid), pod);
  }
  const _v = new THREE.Vector3();
  const fig = staticFigure(el, group, {
    onDraw: (camera, w, h) => onLayout?.([...pods].map(([sid, pod]) => {
      pod.getWorldPosition(_v).project(camera);
      return { sid, x: (_v.x * 0.5 + 0.5) * w, y: (-_v.y * 0.5 + 0.5) * h };
    }), w),
  });
  return {
    setStates(states) {        // {sid: 'live' | 'stale' | 'off'}
      for (const [sid, pod] of pods) pod.material.color.setHex(COLOUR[states[sid] ?? 'off']);
      fig.draw();
    },
    dispose: fig.dispose,
  };
}
