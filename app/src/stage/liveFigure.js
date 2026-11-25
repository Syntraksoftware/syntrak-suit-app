// Our solver's stick figure: joint positions from backend/live.py (cm; body +X right, +Y up, +Z back, the body faces -Z).
// Orthographic camera: perspective made vertical shins look tilted. Every frame: lines between joints, a dot per joint,
// lifted so the lowest joint stands on the floor grid.
import * as THREE from 'three';

// [joint, joint] lines, the tree of backend/raw2bvh/skeleton.py; the upper arms hang off Hips there, drawn from the shoulder here
export const BONES = [
  ['Hips', 'Hip_Left'], ['Hip_Left', 'Calf_Left'], ['Calf_Left', 'Ankle_Left'], ['Ankle_Left', 'Heel_Left'], ['Heel_Left', 'Toe_Left'],
  ['Hips', 'Hip_Right'], ['Hip_Right', 'Calf_Right'], ['Calf_Right', 'Ankle_Right'], ['Ankle_Right', 'Heel_Right'], ['Heel_Right', 'Toe_Right'],
  ['Hips', 'Shoulder_Left'], ['Shoulder_Left', 'UpperArm_Left'], ['UpperArm_Left', 'ForeArm_Left'], ['ForeArm_Left', 'Hand_Left'],
  ['Hips', 'Shoulder_Right'], ['Shoulder_Right', 'UpperArm_Right'], ['UpperArm_Right', 'ForeArm_Right'], ['ForeArm_Right', 'Hand_Right'],
];
const NAMES = [...new Set(BONES.flat())];
const SUNKEN = 0xf1f2f6, INK = 0x131840, EST = 0x2673f2;
const SPAN = 240, MID_Y = 100;                          // cm of height in view, and its middle
export const VIEWS = { front: [0, MID_Y, -500], side: [-500, MID_Y, 0] };   // facing the person; from their left

export function createLiveFigure(el, { getLive }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setClearColor(SUNKEN);
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.GridHelper(400, 16, 0xb9bdcc, 0xd8dbe4));

  const pos = new Float32Array(BONES.length * 6), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: INK })));
  const dotGeo = new THREE.SphereGeometry(2.2, 12, 12), dotMat = new THREE.MeshBasicMaterial({ color: EST });
  const dots = Object.fromEntries(NAMES.map((n) => { const d = new THREE.Mesh(dotGeo, dotMat); scene.add(d); return [n, d]; }));

  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  let raf = 0;
  function setView(v) {
    cam.position.fromArray(VIEWS[v]);
    cam.lookAt(0, MID_Y, 0);
  }
  function fit() {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const hw = (SPAN * w) / h / 2;
    Object.assign(cam, { left: -hw, right: hw, top: SPAN / 2, bottom: -SPAN / 2 });
    cam.updateProjectionMatrix();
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
      const pa = at(a), pb = at(b);
      pos.set(pa && pb ? [...pa, ...pb] : [0, 0, 0, 0, 0, 0], k * 6);   // a missing end: the line collapses to nothing
    });
    geo.attributes.position.needsUpdate = true;
    geo.computeBoundingSphere();
    for (const n of NAMES) {
      const p = at(n);
      dots[n].visible = !!p;
      if (p) dots[n].position.fromArray(p);
    }
    renderer.render(scene, cam);
  }
  setView('front');
  frame();

  return {
    setView,
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
