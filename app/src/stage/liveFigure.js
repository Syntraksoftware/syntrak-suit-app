// Our solver's stick figure: joint positions from backend/live.py (cm; body +X right, +Y up, +Z back, the body faces -Z).
// Drag to rotate, scroll to zoom, right-drag to pan. Orthographic by default (perspective made vertical shins look
// tilted); "3D" switches to a perspective camera. Left limbs blue, right limbs orange. Every frame: lines between joints,
// a dot per joint, lifted so the lowest joint stands on the floor grid.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// [joint, joint] lines, the tree of backend/raw2bvh/skeleton.py; the upper arms hang off Hips there, drawn from the shoulder here
export const BONES = [
  ['Hips', 'Hip_Left'], ['Hip_Left', 'Calf_Left'], ['Calf_Left', 'Ankle_Left'], ['Ankle_Left', 'Heel_Left'], ['Heel_Left', 'Toe_Left'],
  ['Hips', 'Hip_Right'], ['Hip_Right', 'Calf_Right'], ['Calf_Right', 'Ankle_Right'], ['Ankle_Right', 'Heel_Right'], ['Heel_Right', 'Toe_Right'],
  ['Hips', 'Shoulder_Left'], ['Shoulder_Left', 'UpperArm_Left'], ['UpperArm_Left', 'ForeArm_Left'], ['ForeArm_Left', 'Hand_Left'],
  ['Hips', 'Shoulder_Right'], ['Shoulder_Right', 'UpperArm_Right'], ['UpperArm_Right', 'ForeArm_Right'], ['ForeArm_Right', 'Hand_Right'],
];
// where each pod's axes are drawn: halfway along the segment it is strapped to
export const POD_AT = {
  1: ['Hips', 'Hips'], 2: ['Hip_Left', 'Hip_Left'], 3: ['Hip_Right', 'Hip_Right'],
  4: ['Hip_Left', 'Calf_Left'], 5: ['Hip_Right', 'Calf_Right'], 6: ['Calf_Left', 'Ankle_Left'], 7: ['Calf_Right', 'Ankle_Right'],
  8: ['Shoulder_Left', 'UpperArm_Left'], 9: ['Shoulder_Right', 'UpperArm_Right'], 10: ['UpperArm_Left', 'ForeArm_Left'],
  11: ['UpperArm_Right', 'ForeArm_Right'], 12: ['ForeArm_Left', 'Hand_Left'], 13: ['ForeArm_Right', 'Hand_Right'],
};
export const AXES = [['side', 0xe11d48, [1, 0, 0]], ['up', 0x16a34a, [0, 1, 0]], ['front', 0x7c3aed, [0, 0, -1]]];   // at the T-pose
const NAMES = [...new Set(BONES.flat())];
const SUNKEN = 0xf1f2f6, INK = 0x131840, LEFT = 0x2673f2, RIGHT = 0xf28c26;
const SPAN = 240, MID_Y = 100;                          // cm of height in view, and its middle
export const VIEWS = {                                  // facing the person; from their left; from above; three-quarter
  front: [0, MID_Y, -500], side: [-500, MID_Y, 0], top: [0, 600, -0.01], '3d': [-300, 260, -420],
};

export function createLiveFigure(el, { getLive }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setClearColor(SUNKEN);
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.GridHelper(400, 16, 0xb9bdcc, 0xd8dbe4));

  // bones as thin cylinders so depth reads when rotated; colour by side
  const side = (n) => (n.endsWith('_Left') ? LEFT : n.endsWith('_Right') ? RIGHT : INK);
  const boneGeo = new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0).rotateX(Math.PI / 2);
  const mats = {};
  const mat = (c) => (mats[c] ??= new THREE.MeshBasicMaterial({ color: c }));
  const bones = BONES.map(([, b]) => { const m = new THREE.Mesh(boneGeo, mat(side(b))); scene.add(m); return m; });
  const dotGeo = new THREE.SphereGeometry(2.4, 12, 12);
  const dots = Object.fromEntries(NAMES.map((n) => { const d = new THREE.Mesh(dotGeo, mat(side(n))); scene.add(d); return [n, d]; }));

  const axes = Object.fromEntries(Object.keys(POD_AT).map((i) => {      // over the bones, so none is hidden inside the body
    const g = new THREE.Group();
    for (const [, color, dir] of AXES) {
      const m = new THREE.Mesh(boneGeo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }));
      m.scale.set(0.7, 0.7, 13);
      m.lookAt(...dir);
      m.renderOrder = 1;
      g.add(m);
    }
    scene.add(g);
    return [i, g];
  }));

  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
  const persp = new THREE.PerspectiveCamera(40, 1, 1, 5000);
  let cam = ortho, controls = null, raf = 0;
  function bind() {
    const t = controls ? controls.target.clone() : new THREE.Vector3(0, MID_Y, 0);
    controls?.dispose();
    controls = new OrbitControls(cam, renderer.domElement);
    controls.target.copy(t);
    controls.update();
  }
  function setView(v) {
    cam.position.fromArray(VIEWS[v]);
    if (cam === ortho) cam.zoom = 1;
    cam.updateProjectionMatrix();
    controls.target.set(0, MID_Y, 0);
    controls.update();
  }
  function setPerspective(on) {
    const next = on ? persp : ortho;
    if (next === cam) return;
    next.position.copy(cam.position);
    cam = next;
    bind();
    fit();
  }
  function fit() {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const hw = (SPAN * w) / h / 2;
    Object.assign(ortho, { left: -hw, right: hw, top: SPAN / 2, bottom: -SPAN / 2 });
    ortho.updateProjectionMatrix();
    persp.aspect = w / h;
    persp.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(fit);
  ro.observe(el);

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!el.offsetParent) return;                       // tab hidden
    const j = getLive()?.joints ?? {};
    const floor = Math.min(...Object.values(j).map((p) => p[1]));
    const at = (n) => j[n] && [j[n][0], j[n][1] - floor, j[n][2]];
    BONES.forEach(([a, b], k) => {
      const pa = at(a), pb = at(b), m = bones[k];
      m.visible = !!(pa && pb);                         // a missing end: no bone
      if (!m.visible) return;
      const va = new THREE.Vector3(...pa), vb = new THREE.Vector3(...pb);
      m.position.copy(va);
      m.scale.set(0.9, 0.9, Math.max(va.distanceTo(vb), 0.01));
      m.lookAt(vb);
    });
    for (const n of NAMES) {
      const p = at(n);
      dots[n].visible = !!p;
      if (p) dots[n].position.fromArray(p);
    }
    const turns = getLive()?.turns ?? {};
    for (const [i, g] of Object.entries(axes)) {
      const q = turns[i], pa = at(POD_AT[i][0]), pb = at(POD_AT[i][1]);
      g.visible = !!(q && pa && pb);
      if (!g.visible) continue;
      g.position.set(...pa.map((v, k) => (v + pb[k]) / 2));
      g.quaternion.set(q[1], q[2], q[3], q[0]);
    }
    controls.update();
    renderer.render(scene, cam);
  }
  bind();
  setView('front');
  frame();

  return {
    setView,
    setPerspective,
    dispose() {
      cancelAnimationFrame(raf);
      controls.dispose();
      ro.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
