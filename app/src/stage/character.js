// Copied from Telos src/character.js @ fd96a87; keep in sync by hand. Ours alone: hide().
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { limitSplay } from './skisplay.js';

// Kept in public/ (not imported) so the FBX's relative texture references resolve
// in both dev and build.
const FBX_URL = '/skier/Meshy_AI_Downhill_Skier_Rigged_biped_Animation_Walking_withSkin.fbx';

// ── Load status ───────────────────────────────────────────────────────────
//
// The FBX and its texture come to ~46MB, so on a cold load the skier arrives
// long after the skeleton does and the wait otherwise looks like a bug.
//
// Module-level, not per-character: compare mode builds two viewers, and they
// share one load and one readout rather than fight over the element.
// ponytail: writes straight to a known element id. A page without
// #skier-status just gets no readout, which is right for the landing page.
let loadPct     = 0;
let loading     = false;
let statusShown = false;

function renderStatus(msg) {
  const el = document.getElementById('skier-status');
  if (!el) return;
  el.textContent = msg ?? '';
  el.classList.toggle('visible', !!msg);
}

function refreshStatus() {
  if (!statusShown || !loading) return;
  renderStatus(loadPct ? `Loading skier mesh… ${Math.round(loadPct * 100)}%` : 'Loading skier mesh…');
}

// One skier per window: the first character starts the load, every later one (Compare's
// second pane, the next page of the app) awaits the same promise and clones the result.
// Resolves null if the load fails.
// ponytail: a failed load is not retried until the window reloads.
let skierLoad = null;
// Characters not yet disposed. When the last one goes, the template's GPU copies are freed.
let live = 0;

// Geometry, materials and their textures: the GPU's copies only. The CPU data stays,
// so the next viewer's clone re-uploads it.
function freeSkierGPU(template) {
  template.traverse((o) => {
    o.geometry?.dispose();
    for (const m of [o.material].flat()) {
      if (!m) continue;
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      m.dispose();
    }
  });
}

function skier() {
  if (skierLoad) return skierLoad;
  loading = true;
  // A cached load finishes in milliseconds, so showing the readout straight
  // away would just flash it on every reload.
  const statusTimer = setTimeout(() => { statusShown = true; refreshStatus(); }, 400);
  const finish = (msg) => {
    clearTimeout(statusTimer);
    loading = statusShown = false;
    renderStatus(msg);
  };
  skierLoad = new Promise((resolve) => {
    new FBXLoader().load(FBX_URL, (obj) => {
      try {
        obj.animations.length = 0; // the file ships a walk cycle; the BVH is the only source of motion
        let mesh = null;
        obj.traverse((o) => {
          if (o.isSkinnedMesh) mesh = o;
          if (o.isMesh) o.frustumCulled = false; // bones move far outside the bind-pose bounds
        });
        const skeleton = mesh.skeleton;
        skeleton.pose(); // reset to bind pose — node transforms hold walk-cycle frame 0

        // pose() writes each bone's matrix in the mesh's bind space, which already
        // carries the Armature node's Z-up→Y-up rotation. Leaving that node's own
        // transform in place applies it a second time and lays the skier face-down.
        const armature = skeleton.bones[0].parent;
        armature.position.set(0, 0, 0);
        armature.quaternion.identity();
        armature.scale.set(1, 1, 1);

        rigidifySkis(mesh);
        finish(null);
        resolve(obj);
      } catch (err) {
        // No skinned mesh, or a rig that will not pose: same as a failed load, never a hang.
        console.error('Skier model unusable:', err);
        finish('Skier mesh unavailable · stick figure only');
        resolve(null);
      }
    }, (xhr) => {
      if (xhr.total) loadPct = Math.max(loadPct, xhr.loaded / xhr.total);
      refreshStatus();
    }, () => {
      console.error('Failed to load skier model:', FBX_URL);
      finish('Skier mesh unavailable · stick figure only');
      resolve(null);
    });
  });
  return skierLoad;
}

// The skier template itself, posed in its bind A-pose (null if it failed to load), for a
// page that shows the mesh without a BVH (the Suit place). Clone it; never dispose it.
export const loadSkier = skier;

// Reassigns shin weights below the ski line to the foot, so each ski stays a
// rigid plank instead of twisting between its tip and tail. Index-only edit —
// the weights themselves are untouched, so they still sum to 1.
function rigidifySkis(skinned) {
  const bones = skinned.skeleton.bones;
  const remap = new Map();
  for (const [from, to] of Object.entries(SKI_REBIND)) {
    const f = bones.findIndex(b => b.name === from);
    const t = bones.findIndex(b => b.name === to);
    if (f >= 0 && t >= 0) remap.set(f, t);
  }
  if (!remap.size) return;

  const geo = skinned.geometry;
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const skiTop = min.y + (max.y - min.y) * SKI_HEIGHT_FRAC;

  const pos = geo.attributes.position, idx = geo.attributes.skinIndex;
  const slots = ['x', 'y', 'z', 'w'];
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > skiTop) continue;
    for (const s of slots) {
      const to = remap.get(idx[`get${s.toUpperCase()}`](i));
      if (to !== undefined) idx[`set${s.toUpperCase()}`](i, to);
    }
  }
  idx.needsUpdate = true;
}

// The vertices along the skis' base: in bind space, the bottom SKI_BASE_FRAC of the model.
function baseVertices(skinned) {
  const pos = skinned.geometry.attributes.position;
  const { min, max } = skinned.geometry.boundingBox; // computed by rigidifySkis
  const top = min.y + (max.y - min.y) * SKI_BASE_FRAC;
  const out = [];
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) <= top) out.push(i);
  return out;
}

// BVH bone → character bone. The rig has 3 spine bones to the BVH's 4 and no
// finger bones. Retargeting works in world space, so a skipped BVH bone's
// rotation is inherited by whatever descendant is mapped next — that's why
// Spine2 is absent and Spine3 drives Spine02.
const BONE_MAP = {
  Hips: 'Hips',
  LeftUpperLeg: 'LeftUpLeg',    RightUpperLeg: 'RightUpLeg',
  LeftLowerLeg: 'LeftLeg',      RightLowerLeg: 'RightLeg',
  LeftFoot: 'LeftFoot',         RightFoot: 'RightFoot',
  LeftToe: 'LeftToeBase',       RightToe: 'RightToeBase',
  // The rig's spine names run top-down, opposite to the BVH's: char 'Spine02'
  // is the bone just above the hips and char 'Spine' is the one under the neck.
  Spine: 'Spine02', Spine1: 'Spine01', Spine3: 'Spine',
  Neck: 'neck', Head: 'Head',
  LeftShoulder: 'LeftShoulder', RightShoulder: 'RightShoulder',
  LeftUpperArm: 'LeftArm',      RightUpperArm: 'RightArm',
  LeftLowerArm: 'LeftForeArm',  RightLowerArm: 'RightForeArm',
  LeftHand: 'LeftHand',         RightHand: 'RightHand',
};

// Bones the BVH shouldn't drive. They keep their bind rotation relative to their
// parent, so each follows the limb it sits on instead of its own noisy channel:
// the rig has no finger bones so wrist twist only makes the rigid glove wobble,
// mocap head yaw wanders off the torso, and the ski bones sit at the ski tip
// where every degree of toe rotation swings a 54cm lever.
const FOLLOW_PARENT = new Set(['LeftHand', 'RightHand', 'neck', 'Head', 'LeftToeBase', 'RightToeBase']);

// Carve hinge: the feet are hinged flat against the snow. Pitch is locked to the
// ground plane and the only rotation left is roll, taken from how far the shin
// leans sideways — that lean is what puts the ski on edge.
//
// Heading comes from the captured foot's own ankle→toe axis, flattened. Taking it
// from the root's travel direction was tried first and is unusable on this data:
// measured on ski5.bvh the travel direction swept 230° (-108°→+122°) over seven
// seconds while the pelvis held steady near -50°, so the skis span free of the
// legs. Slalom genuinely swings the track across the fall line, and any drift in
// a video-derived root lands straight on the skis.
const HINGE_FEET = new Set(['LeftFoot', 'RightFoot']);

// One skinned mesh: a limb is left out by shrinking its bone into the joint. Not 0, which has no rotation to read back.
export const HIDDEN = 0.01;

// Joints that are not the same anatomy on both rigs, so they can't be used as
// direction references when aligning rest poses (see the alignment pass).
const NO_ALIGN_REF = new Set(['LeftToeBase', 'RightToeBase']);

// The auto-rig bled shin influence onto the back half of each ski — measured on
// the bottom 6% of the mesh, the tail carries ~20% of its weight on Leg bones
// while the tip carries none. With the foot hinged flat and the shin still free
// to rotate, the two ends of the board disagree and it visibly twists. Move that
// weight down onto the foot: a ski is a rigid plank, and the boot's lower shell
// is rigid around the foot too, so nothing below this height should follow the
// shin. (The cuff, which genuinely does flex with the shin, sits well above it.)
const SKI_HEIGHT_FRAC = 0.06; // of the model's height, in bind space
// The skis' base: the bottom sliver of the mesh, where the Replay meets the snow.
const SKI_BASE_FRAC = 0.01;
const SKI_REBIND = { LeftLeg: 'LeftFoot', RightLeg: 'RightFoot' };

// Hip-to-ground chain on each rig — used for uniform scale. Bone offsets never
// animate (BVH only writes rotations below the root), so this ratio is stable.
const LEG_BVH  = ['LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot'];
const LEG_CHAR = ['LeftUpLeg', 'LeftLeg', 'LeftFoot'];

/**
 * Skinned skier mesh driven by the BVH skeleton.
 * The FBX loads once per window (see skier()); attach() re-binds it to each newly loaded BVH.
 */
export function createCharacter(scene) {
  let group      = null;
  let charHips   = null;
  let bvhHips    = null;
  let pairs      = [];   // { bvh, char, rest, wq } in char-hierarchy order (parents first)
  let visible    = true;
  let attached   = false; // no BVH bound yet — the rig would otherwise stand in bind pose
  let pending    = null; // BVH skeleton that arrived before the FBX finished loading
  let skinned    = null;
  let skiBase    = [];   // vertex indices of the skis' base, see skiLow()
  let hidden     = new Set(); // BVH bones whose limb is not drawn, see hide()
  const restWorld = new Map(); // char bone name → bind-pose world quaternion
  const restPos   = new Map(); // char bone name → bind-pose world position

  const rootParentQ = new THREE.Quaternion(); // world rotation above charHips — constant
  const worldOf     = new Map();              // char bone → its world quat this frame
  const _qb = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _qp = new THREE.Quaternion();
  const _qt = new THREE.Quaternion(), _qh = new THREE.Quaternion();
  const _pa = new THREE.Vector3(),    _pb = new THREE.Vector3();
  const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _s = new THREE.Vector3();
  const _u2 = new THREE.Vector3(), _r2 = new THREE.Vector3();
  const _knee = new THREE.Vector3(), _ankle = new THREE.Vector3(), _toe = new THREE.Vector3();
  const _m4 = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0);
  // Normal of the surface the skis are hinged to. World up unless a page with a
  // sloped ground sets it (run/scene3d.js) — the viewer never does, so it stays flat.
  const groundUp = new THREE.Vector3(0, 1, 0);

  let disposed = false;
  live++;

  skier().then((template) => {
    if (disposed || !template) return;
    group = clone(template);
    group.traverse((o) => { if (o.isSkinnedMesh) skinned = o; });
    group.updateMatrixWorld(true);
    skinned.skeleton.bones.forEach((b) => {
      restWorld.set(b.name, b.getWorldQuaternion(new THREE.Quaternion()));
      restPos.set(b.name, b.getWorldPosition(new THREE.Vector3()));
    });
    skiBase = baseVertices(skinned);
    group.visible = visible && attached;
    scene.add(group);
    if (pending) { attach(pending); pending = null; }
  });

  /** Bind to a BVH skeleton. Safe to call before the FBX has loaded. */
  function attach(skeleton) {
    if (!group) { pending = skeleton; return; }

    const byName = new Map();
    group.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
    charHips = byName.get('Hips');
    bvhHips  = skeleton.bones[0];

    const chain = (names, lookup) =>
      names.reduce((sum, n) => sum + (lookup(n)?.position.length() ?? 0), 0);
    group.scale.setScalar(
      chain(LEG_BVH, n => skeleton.bones.find(b => b.name === n)) / chain(LEG_CHAR, n => byName.get(n))
    );
    group.position.set(0, 0, 0);
    group.updateMatrixWorld(true);
    charHips.parent.getWorldQuaternion(rootParentQ);

    const toBvh = new Map(Object.entries(BONE_MAP).map(([bvh, char]) => [char, bvh]));
    pairs = [];
    charHips.traverse((cb) => { // depth-first, so a parent is always pushed before its children
      const bvhBone = skeleton.bones.find(b => b.name === toBvh.get(cb.name));
      if (!bvhBone) return;
      // rest comes from the cached bind pose, not the bone's current orientation —
      // by the second BVH load the bones are holding a retargeted pose.
      // Kept in pairs even when parent-following: the rest-alignment pass below
      // uses these joints as direction references for the bones above them.
      pairs.push({
        bvh: bvhBone, char: cb, follows: FOLLOW_PARENT.has(cb.name),
        rest: restWorld.get(cb.name).clone(), wq: new THREE.Quaternion(), size: cb.scale.clone(),
      });
    });

    // Rest-pose alignment. Copying a rotation only lands the limb in the right
    // place if both rigs start from the same rest direction, and they don't —
    // the model binds in an A-pose while the BVH's rest has the arms elsewhere.
    // Fold the bind→BVH-rest rotation into each bone's rest offset, measured
    // between the same two joints on both rigs. Without this the hands land
    // ~35cm off and the sleeves shred at the elbow.
    // Aiming one rig's bone at the other only works when the target joint is the
    // same anatomy on both. The toe pair is not: the BVH's Toe is the ball of the
    // foot (offset 33.5° below horizontal) while the model's ToeBase sits at the
    // ski tip, roughly horizontal and 54cm out. Aligning them pitches the whole
    // ski ~33° and drives its tail through the ground, so the foot skips the pass
    // and inherits the shin's correction instead — sole stays parallel to the ski,
    // and the edge angle still comes through as the leg's roll.
    const parentPair = new Map(pairs.map(p => [p.char, p]));
    const firstChild = new Map();
    for (const p of pairs) {
      if (NO_ALIGN_REF.has(p.char.name)) continue;
      const parent = parentPair.get(p.char.parent);
      if (parent && !firstChild.has(parent.char)) firstChild.set(parent.char, p);
    }
    const _dc = new THREE.Vector3(), _db = new THREE.Vector3();
    const align = new Map(); // char bone → the correction applied to it
    for (const p of pairs) {
      const child = firstChild.get(p.char);
      if (!child) continue;
      _dc.copy(restPos.get(child.char.name)).sub(restPos.get(p.char.name)).normalize();
      _db.copy(child.bvh.position).normalize(); // BVH rest rotations are identity, so the offset is the world direction
      const m = new THREE.Quaternion().setFromUnitVectors(_dc, _db);
      align.set(p.char, m);
      p.rest.premultiply(m);
    }
    // Leaves (hands, toes, head) have no mapped child to aim at, so they inherit
    // their parent's correction — near enough, since each sits roughly in line
    // with its parent in both rest poses, and leaving them uncorrected keeps the
    // A-pose twist in the gloves.
    for (const p of pairs) {
      if (align.has(p.char)) continue;
      const m = align.get(p.char.parent);
      if (m) p.rest.premultiply(m);
    }

    // Hinge setup: record each foot's flat-on-the-ground bind frame, so the
    // per-frame construction only has to supply heading and roll.
    for (const p of pairs) {
      if (!HINGE_FEET.has(p.char.name)) continue;
      const toe = p.char.children.find(c => c.isBone);
      if (!toe) continue;
      _f.copy(restPos.get(toe.name)).sub(restPos.get(p.char.name));
      _f.y = 0; // the ski's long axis, flattened — that's the hinge line
      if (_f.lengthSq() < 1e-9) continue;
      _f.normalize();
      _r.crossVectors(UP, _f);
      p.hinge = {
        knee: p.bvh.parent,                            // BVH shin: knee → ankle sets edge angle
        toe:  p.bvh.children.find(c => c.isBone),      // BVH ankle → toe gives where the ski points
        bindBasisInv: new THREE.Quaternion().setFromRotationMatrix(_m4.makeBasis(_r, UP, _f)).invert(),
        bindWorld: restWorld.get(p.char.name).clone(),
      };
      if (!p.hinge.toe) delete p.hinge;
    }

    attached = true;
    group.visible = visible;
    update();
  }

  /** Copy the current BVH pose onto the character. Call after each mixer update. */
  // Where each ski points: the captured foot's own axis, flattened onto the ground, so
  // each ski stays attached to its leg; then held near parallel (skisplay.js).
  function aimSkis() {
    const skis = pairs.filter((p) => p.hinge);
    for (const p of skis) {
      p.hinge.toe.getWorldPosition(_toe);
      p.bvh.getWorldPosition(_ankle);
      p.heading ??= new THREE.Vector3();
      p.heading.subVectors(_toe, _ankle);
      p.heading.addScaledVector(groundUp, -p.heading.dot(groundUp)); // flatten onto the ground surface
      if (p.heading.lengthSq() < 1e-9) p.heading.set(0, 0, 1); // foot pointing straight down; any heading will do
      p.heading.normalize();
    }
    if (skis.length !== 2 || skis.some((p) => hidden.has(p.bvh.parent.name) || hidden.has(p.bvh.parent.parent.name))) return; // a leg not drawn must not turn the other ski
    const [l, r] = skis;
    _r.crossVectors(groundUp, l.heading).normalize(); // [x, z] on the ground: x along _r, z along the left ski
    _s.copy(l.heading);
    const [a, b] = limitSplay([0, 1], [r.heading.dot(_r), r.heading.dot(_s)]);
    l.heading.copy(_r).multiplyScalar(a[0]).addScaledVector(_s, a[1]);
    r.heading.copy(_r).multiplyScalar(b[0]).addScaledVector(_s, b[1]);
  }

  function update() {
    if (!pairs.length || !visible) return;

    aimSkis();
    worldOf.clear();
    for (const p of pairs) {
      p.char.scale.copy(p.size).multiplyScalar(hidden.has(p.bvh.name) ? HIDDEN : 1);
      const qp = worldOf.get(p.char.parent) ?? rootParentQ;
      if (p.follows) {
        // Left at its bind rotation — just carry the resulting world quat forward
        // so anything below it (Head under neck) still resolves correctly.
        _qd.copy(qp).multiply(p.char.quaternion);
      } else if (p.hinge) {
        // Flat to the ground, aimed down the track; roll is the only freedom left.
        // Edge angle = how far the shin leans across the ski. The ankle sitting to
        // the +r side of the knee means the skier is inclined to -r, so the ski
        // rolls that way: its +r edge lifts and the -r edge bites.
        p.hinge.knee.getWorldPosition(_knee);
        p.bvh.getWorldPosition(_ankle);
        p.hinge.toe.getWorldPosition(_toe);

        _f.copy(p.heading); // see aimSkis
        _s.subVectors(_ankle, _knee);
        _r.crossVectors(groundUp, _f).normalize();
        const roll = Math.atan2(_s.dot(_r), -_s.dot(groundUp));

        _u2.copy(groundUp).applyQuaternion(_qh.setFromAxisAngle(_f, roll));
        _r2.crossVectors(_u2, _f);
        _qt.setFromRotationMatrix(_m4.makeBasis(_r2, _u2, _f));
        _qd.copy(_qt).multiply(p.hinge.bindBasisInv).multiply(p.hinge.bindWorld);
        p.char.quaternion.copy(_qp.copy(qp).invert()).multiply(_qd);
      } else {
        // BVH bind pose is all-identity rotations, so the rest offset is just the
        // character's own bind orientation: desired world = bvhWorld * charBind.
        p.bvh.getWorldQuaternion(_qb);
        _qd.copy(_qb).multiply(p.rest);
        p.char.quaternion.copy(_qp.copy(qp).invert()).multiply(_qd);
      }
      worldOf.set(p.char, p.wq.copy(_qd));
    }

    // Translate the whole rig so its hips land on the BVH hips. Pure translation,
    // so no space conversion needed — and the in-place lock comes along for free.
    group.updateMatrixWorld(true);
    charHips.getWorldPosition(_pa);
    bvhHips.getWorldPosition(_pb);
    group.position.add(_pb.sub(_pa));
  }

  /** Do not draw these limbs (BVH bone names), nor what hangs off them. */
  function hide(names) { hidden = names; }

  function setVisible(v) {
    visible = v;
    if (group) group.visible = v && attached;
    if (v) update();
  }

  function detach() {
    pairs = [];
    attached = false;
    if (group) group.visible = false;
    charHips = bvhHips = null;
  }

  function setGroundUp(v) { groundUp.copy(v).normalize(); }

  // How low the skis reach along `up`: the smallest v·up over the base, in world
  // space, for the pose update() last wrote. null while there is no mesh to stand
  // on (still loading, hidden, or not bound yet); the caller falls back to joints.
  function skiLow(up) {
    if (!pairs.length || !visible || !skiBase.length) return null;
    // Fresh matrices: update() moved the group after its last pass, and the viewer's
    // stage above it may have moved too. updateMatrixWorld, not updateWorldMatrix,
    // on the group: only the former refreshes the SkinnedMesh's bind inverse.
    group.parent?.updateWorldMatrix(true, false);
    group.updateMatrixWorld(true);
    let low = Infinity;
    for (const i of skiBase) low = Math.min(low, skinned.getVertexPosition(i, _pa).applyMatrix4(skinned.matrixWorld).dot(up));
    return low;
  }

  // Takes this character's mesh out of its parent and makes a late-arriving load add
  // nothing. Geometry, materials and textures are shared by every clone: they are freed
  // only when the last live character goes (this clone's own bone texture always is).
  function dispose() {
    if (disposed) return;
    disposed = true;
    live--;
    skinned?.skeleton.dispose();
    detach();
    pending = null;
    if (group) { group.removeFromParent(); group = null; }
    if (live === 0) skierLoad?.then((t) => { if (t && live === 0) freeSkierGPU(t); });
  }

  return { attach, update, hide, setVisible, detach, setGroundUp, skiLow, dispose };
}
