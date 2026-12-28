// Still pictures of our skier (Sensors, Calibrate): the Telos rig cloned, posed by aiming bones, drawn once
// with a fixed orthographic camera, redrawn only on resize or when asked.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadSkier } from './character.js';

const HEIGHT = 1.75;      // metres, head to sole
const VIEW = [1.95, 2.05];   // [width, height] the still camera shows at least (m)

/** Orthographic frustum size (m) for a w x h box: as close as fits both the height and the arm span. */
export function frameSize(w, h, [vw, vh] = VIEW) {
  const H = Math.max(vh, (vw * h) / w);
  return { W: (H * w) / h, H };
}

/** Turn bone `name` (in world space) so the direction to `child` lies along `dir`. Parents may be rotated. */
export function aimBone(bones, name, child, dir) {
  const b = bones.get(name), c = bones.get(child);
  if (!b || !c) return;
  b.updateWorldMatrix(true, true);
  const cur = c.getWorldPosition(new THREE.Vector3()).sub(b.getWorldPosition(new THREE.Vector3())).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(cur, dir.clone().normalize());
  const world = turn.multiply(b.getWorldQuaternion(new THREE.Quaternion()));
  b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
  b.updateWorldMatrix(false, true);
}

export function bonesOf(obj) {
  const m = new Map();
  obj.updateMatrixWorld(true);
  obj.traverse((n) => { if (n.isBone) m.set(n.name, n); });
  return m;
}

/** A fresh copy of the skier, 1.75 m tall, standing on y = 0 at the origin, skis straight ahead (+z). */
export async function skierCopy() {
  const template = await loadSkier();
  if (!template) return null;
  const sk = clone(template);
  sk.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(sk), size = box.getSize(new THREE.Vector3());
  sk.scale.multiplyScalar(HEIGHT / size.y);
  sk.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(sk);
  sk.position.sub(new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2));
  const bones = bonesOf(sk), ahead = new THREE.Vector3(0, 0, 1);
  aimBone(bones, 'LeftFoot', 'LeftToeBase', ahead);      // the bind pose splays the skis; a still picture wants them parallel
  aimBone(bones, 'RightFoot', 'RightToeBase', ahead);
  return sk;
}

/** Arms (and forearms) straight: 'tpose' out to the sides, 'forward' to the front, 'armsdown' by the sides. */
export function pose(sk, kind) {
  const bones = bonesOf(sk);
  for (const side of ['Left', 'Right']) {
    const arm = bones.get(`${side}Arm`).getWorldPosition(new THREE.Vector3());
    const out = Math.sign(bones.get(`${side}ForeArm`).getWorldPosition(new THREE.Vector3()).x - arm.x) || 1;
    const dir = kind === 'tpose' ? new THREE.Vector3(out, 0, 0) : kind === 'armsdown' ? new THREE.Vector3(out * 0.12, -1, 0) : new THREE.Vector3(0, 0, 1);
    aimBone(bones, `${side}Arm`, `${side}ForeArm`, dir);
    aimBone(bones, `${side}ForeArm`, `${side}Hand`, dir);
  }
  return sk;
}

/** Draw `object` into `el` with a front camera (turned by `yaw`). onDraw(camera, w, h) after each draw.
 *  rotate: drag to turn, scroll to zoom, double-click to go back; it still draws only when something changes. */
export function staticFigure(el, object, { yaw = 0, onDraw, rotate = false, view = VIEW } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(devicePixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8dbe6, 2.3));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1.5, 3, 4);
  scene.add(sun);
  const turn = new THREE.Group();
  turn.rotation.y = yaw;
  turn.add(object);
  scene.add(turn);
  const camera = new THREE.OrthographicCamera();
  camera.position.set(0, 0.92, 5);
  camera.lookAt(0, 0.92, 0);
  function draw() {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const { W, H } = frameSize(w, h, view);   // fit both: a T-pose is wider than tall
    Object.assign(camera, { left: -W / 2, right: W / 2, top: H / 2, bottom: -H / 2, near: 0.1, far: 20 });
    camera.updateProjectionMatrix();
    scene.updateMatrixWorld(true);
    renderer.render(scene, camera);
    onDraw?.(camera, w, h);
  }
  let controls = null;
  if (rotate) {
    const target = new THREE.Vector3(0, 0.92, 0), home = () => { camera.position.set(0, 0.92, 5); camera.zoom = 1; controls.target.copy(target); controls.update(); };
    controls = new OrbitControls(camera, renderer.domElement);
    Object.assign(controls, { enablePan: false, minZoom: 0.6, maxZoom: 3, maxPolarAngle: Math.PI * 0.62 });
    controls.target.copy(target);
    controls.update();   // the constructor already aimed the camera at the origin; aim it at the skier's middle
    controls.addEventListener('change', draw);
    renderer.domElement.addEventListener('dblclick', home);
    renderer.domElement.style.cursor = 'grab';
  }
  const ro = new ResizeObserver(draw);
  ro.observe(el);
  draw();
  return { scene, camera, draw, dispose() { ro.disconnect(); controls?.dispose(); renderer.dispose(); renderer.domElement.remove(); } };
}
