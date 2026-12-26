// The Live 3D stage: Telos's skier driven by the proxy rig, on a light Telos stage.
// Every frame: slerp the proxy between the last two backend poses, let Telos's character.js retarget it,
// then lift the figure so the skis rest on the ground (squat lowers the hips, feet stay down).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createCharacter, HIDDEN } from './character.js';
import { buildProxy, applyPose, restPose, footLift } from './proxy.js';

const SUNKEN = 0xf1f2f6, INK = 0x131840, EST = 0x2673f2;
const HIPS_Y = 0.83;
const TARGET = new THREE.Vector3(0, 0.85, 0);
// figure faces +z: Front looks from +z, Side from the figure's left (+x)
export const VIEWS = { front: [0, 1.0, 3.6], side: [3.6, 1.0, 0], top: [0, 4.6, 0.01], free: [1.4, 1.3, 3.4] };
const UP = new THREE.Vector3(0, 1, 0);

export function createStage(el, { getPose, getHidden = () => new Set() }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setClearColor(SUNKEN);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8dbe4, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.0);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1.8, 64), new THREE.MeshStandardMaterial({ color: 0xe4e6ee, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const proxy = buildProxy(), hips = proxy.bones[0];
  scene.add(hips);
  const character = createCharacter(scene);
  character.attach(proxy);

  // Skeleton mode: our own data's skeleton, ink lines and blue joint dots drawn over everything
  const bones = new THREE.SkeletonHelper(hips);
  bones.material.depthTest = false;
  bones.material.vertexColors = false;
  bones.material.color = new THREE.Color(INK);
  bones.renderOrder = 2;
  scene.add(bones);
  const dotGeo = new THREE.SphereGeometry(0.018, 12, 12), dotMat = new THREE.MeshBasicMaterial({ color: EST, depthTest: false });
  const dots = proxy.bones.filter((b) => b.userData.ours).map((b) => { const d = new THREE.Mesh(dotGeo, dotMat); d.renderOrder = 3; b.add(d); return d; });

  const cam = new THREE.PerspectiveCamera(35, 1, 0.05, 100), side = new THREE.PerspectiveCamera(35, 1, 0.05, 100);
  side.position.fromArray(VIEWS.side);
  side.lookAt(TARGET);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.target.copy(TARGET);
  controls.enableDamping = true;
  let view = 'front', lift = 0, raf = 0;

  function setView(v) {
    view = v;
    cam.position.fromArray(VIEWS[v === 'split' ? 'front' : v]);
    controls.target.copy(TARGET);
    controls.enabled = true;                          // every view can be dragged round; the buttons only set where you start
    controls.update();
    fit();
  }
  function setShow(s) {
    character.setVisible(s !== 'bones');
    bones.visible = s !== 'skin';
    dots.forEach((d) => { d.visible = s !== 'skin'; });
  }
  function fit() {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const aspect = view === 'split' ? w / 2 / h : w / h;
    for (const c of [cam, side]) { c.aspect = aspect; c.updateProjectionMatrix(); }
  }
  const ro = new ResizeObserver(fit);
  ro.observe(el);

  const _p = new THREE.Vector3();
  function lowestJoint() {      // while the mesh is still loading: the proxy's toes and feet
    let low = Infinity;
    for (const n of ['LeftToe', 'RightToe', 'LeftFoot', 'RightFoot']) low = Math.min(low, proxy.getBoneByName(n).getWorldPosition(_p).y);
    return low;
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!el.offsetParent) return;                // tab hidden: skip the work, keep the stage
    const pose = getPose();
    if (pose) {
      const now = performance.now() / 1000, span = pose.tCur - pose.tPrev;
      const a = span > 0 ? Math.min(1, Math.max(0, (now - pose.tCur) / span)) : 1;
      applyPose(proxy, pose.prev, pose.cur, a);
    } else applyPose(proxy, restPose(), restPose(), 1);       // no suit: stand at rest
    const off = getHidden(), leg = (s) => !['Hips', `${s}UpperLeg`, `${s}LowerLeg`].some((n) => off.has(n));
    for (const b of proxy.bones) b.scale.setScalar(off.has(b.name) ? HIDDEN : 1);
    character.hide(off);
    if (!leg('Left') && !leg('Right')) lift = 0;             // no foot to stand on: hips at their usual height
    hips.position.y = HIPS_Y + lift;
    hips.updateMatrixWorld(true);
    character.update();
    if (leg('Left') || leg('Right')) lift += footLift(character.skiLow(UP) ?? lowestJoint());   // keep the lowest point on the ground
    controls.update();
    const w = el.clientWidth, h = el.clientHeight;
    if (view === 'split') {
      renderer.setScissorTest(true);
      renderer.setViewport(0, 0, w / 2, h); renderer.setScissor(0, 0, w / 2, h); renderer.render(scene, cam);
      renderer.setViewport(w / 2, 0, w / 2, h); renderer.setScissor(w / 2, 0, w / 2, h); renderer.render(scene, side);
      renderer.setScissorTest(false);
    } else {
      renderer.setViewport(0, 0, w, h);
      renderer.render(scene, cam);
    }
  }
  setView('front');
  setShow('skin');
  frame();

  return {
    setView, setShow,
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      character.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
