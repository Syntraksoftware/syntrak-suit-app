"""Live posture from our own raw-to-BVH chain (backend/raw2bvh, vendored from syntrak-motion; spec research/spec/raw2bvh.tex).

Keeps each pod's newest raw quaternion (hub-os IMU_RAW: chip -> world) and solves one frame on request (20 Hz, __main__):
  {"type": "live_pose", "joints": {joint name: [x, y, z] cm, Hips at 0}, "turns": {pod: [w, x, y, z] since the T-pose}, "missing": [pod], "bad": {pod: reason}, "cal": {...}}
Body frame +X right, +Y up, +Z back (the body faces -Z). missing: pods with no fresh valid sample (not drawn, nor what hangs off them).
Calibration, command live_capture (pose "tpose" | "armsdown" | "squat"): READY_S to get into position, then the first two
average HOLD_S of samples per pod. The watch's calibration (hub-os CAL_STATUS, on_cal) captures the same poses by itself:
the last HOLD_S of steps 1 (T-pose) and 2 (arms down), all of step 3 (squats), each kept only if the hub calls it good.
The T-pose gives every pod's tilt from gravity (mount.tilt_only_mount) and the reference; arms down adds the arm pods' turn
(mount.estimate_mounts), as syntrak-motion research/tools/raw2bvh_replay.py measured_qexp. Squats record SQUAT_S of every
sample (2-3 slow squats) and add the leg pods' turn about the vertical (mount.leg_mounts; a pod whose spread is over 15 deg
keeps its tilt-only mount). Before a T-pose: no figure (joints {}, reference None).
The Live skier's shoulders go up and down with pods 8 and 9 (lifts; spec research/spec/shoulder.tex).
"""
from math import asin, atan2, degrees, exp

from backend.raw2bvh import calibration, fk, mount, skeleton, solve
from backend.raw2bvh.quaternion import align_sign, from_axis_angle, inv, mul, normalize, rotate_vector, vangle
from backend.raw2bvh.sample_loader import check_raw

READY_S = 3.0          # get into position after pressing Capture
HOLD_S = 2.0
SQUAT_S = 8.0
POSES = {"tpose": HOLD_S, "armsdown": HOLD_S, "squat": SQUAT_S}
HUB_HOLD_S = {1: 5.0, 2: 5.0, 3: 25.0}   # the watch's hold after its 3 s get-ready (calibration_capture.tex): shown as "hold"
HUB_STEPS = {1: ("tpose", HOLD_S), 2: ("armsdown", HOLD_S), 3: ("squat", 25.0)}   # hub-os cal_capture.c WINDOW: 8, 13, 15 s (step 3: 25 s before 2026-12-28; the longer one keeps every squat of both)
HUB_END_S = 1.0         # the step was left with more than this on its clock: cancelled, not finished
HUB_GONE_S = 1.0        # no CAL_STATUS for this long (it comes at 5 Hz): the hub stopped calibrating
WAIST_TIP_DEG = 15.0    # more than this between T-pose and arms down: the waist pod is loose
STALE_S = 0.5           # a pod not heard for this long is left out of the frame
PODS = range(1, 14)
I = (1.0, 0.0, 0.0, 0.0)

# The Live stage's character (app/src/stage/proxy.js) as our pods drive it: proxy bone -> (pod, proxy parent, rest).
# The proxy's frame is +Y up, faces +Z, anatomical left at +X; ours is +X right, +Y up, +Z back, faces -Z. The two
# differ by a turn of 180 deg about Y, (x, y, z) -> (-x, y, -z), a proper rotation: q -> c q c^-1 with c = (0, 0, 1, 0)
# is (w, x, y, z) -> (w, -x, y, -z). The proxy's rest is identity with the arms hanging down; ours (the T-pose
# reference) has them straight out, so each arm bone's world rotation is W_pod (proxy frame) times rest, the turn
# about Z that lifts the hanging arm out to its side. Pods 2, 3 (hips) have no proxy bone: the
# thigh's W already carries the hip's. Pods 8, 9 (shoulders) lift theirs (lifts). Bones with no pod (pelvis, spine, neck, head, hands, feet) stay at identity
# against their parent, so they follow it; a missing pod's bone too.
REST_L, REST_R = from_axis_angle((0, 0, 1), 90), from_axis_angle((0, 0, 1), -90)   # -Y to +X (left), to -X (right)
STAGE = {"Hips": (1, None, None),
         "Thigh_L": (4, "Hips", None), "Shin_L": (6, "Thigh_L", None),
         "Thigh_R": (5, "Hips", None), "Shin_R": (7, "Thigh_R", None),
         "UpperArm_L": (10, "Hips", REST_L), "ForeArm_L": (12, "UpperArm_L", REST_L),
         "UpperArm_R": (11, "Hips", REST_R), "ForeArm_R": (13, "UpperArm_R", REST_R)}


# Shoulder lift from gravity, which does not drift; the turn forward and back from the fast part of the pod's heading, which does.
LIFT_DEG = 20.0             # knob, not measured: how far the drawn collarbone rises from arms down to the T-pose
LIFT_RANGE = (-0.25, 1.75)  # in those units: drooping, to a full shrug or an arm overhead
TURN_TAU_S = 10.0           # knob: the heading's slow mean, taken off; a shoulder held turned goes back over 20 to 30 s
TURN_MAX_DEG = 25.0
TURN_GAP_S = 1.0            # a pod back after this long starts from no turn
LIFT_MIN_DEG = 15.0         # a pod that tips less than this between the two poses says nothing about the shoulder
SHOULDERS = {8: ("L", -1), 9: ("R", 1)}    # pod: side, its outward direction along +X


def shoulder_tilts(d):
    """{8 or 9: deg}: how far the pod's outward axis points up, less the waist's own sideways lean (0 at the T-pose)."""
    up = {i: rotate_vector(inv(d[i]), (0, 1, 0))[0] for i in (1, *SHOULDERS) if i in d}
    return {i: degrees(asin(max(-1, min(1, out * up[i]))) - asin(max(-1, min(1, out * up[1]))))
            for i, (_, out) in SHOULDERS.items() if i in up and 1 in up}


def wrap180(a):
    return (a + 180) % 360 - 180


def shoulder_headings(d):
    """{8 or 9: deg}: turn about the vertical against the waist. Drift adds to it exactly (shoulder.tex)."""
    h = {i: 2 * degrees(atan2(d[i][2], d[i][0])) for i in (1, *SHOULDERS) if i in d}
    return {i: wrap180(h[i] - h[1]) for i in SHOULDERS if i in h and 1 in h}


def lift_shoulders(bones, tilts, turns, down):
    """Add Shoulder_L/R to the stage's bones; the arm keeps its own direction. turns: the headings less their slow mean;
    down: shoulder_tilts with the arms down."""
    for i, tilt in tilts.items():
        side, out = SHOULDERS[i]
        if down.get(i, 0) > -LIFT_MIN_DEG or f"UpperArm_{side}" not in bones:
            continue
        lift = LIFT_DEG * max(LIFT_RANGE[0], min(LIFT_RANGE[1], 1 - tilt / down[i]))
        turn = max(-TURN_MAX_DEG, min(TURN_MAX_DEG, turns.get(i, 0) * LIFT_DEG / -down[i]))
        s = mul(from_axis_angle((0, 1, 0), turn), from_axis_angle((0, 0, 1), -out * lift))   # the proxy's left is at +X: about +Z it goes up
        bones[f"Shoulder_{side}"] = list(s)
        bones[f"UpperArm_{side}"] = list(mul(inv(s), bones[f"UpperArm_{side}"]))
    return bones


def stage_bones(w):
    """{pod: world rotation, our frame} (fk.forward_kinematics) -> {proxy bone: local rotation [w, x, y, z]}."""
    world = {}
    for name, (pod, _, rest) in STAGE.items():
        if pod in w:
            q0, x, y, z = w[pod]
            world[name] = (q0, -x, y, -z) if rest is None else mul((q0, -x, y, -z), rest)
    return {n: list(mul(inv(world[STAGE[n][1]]), q) if STAGE[n][1] else q)
            for n, q in world.items() if STAGE[n][1] is None or STAGE[n][1] in world}


def tilt_only(qexp, raw):
    """A segment's rotation from the T-pose by gravity alone, no heading: the smallest turn that brings its up axis upright."""
    return mul(mount.tilt_only_mount(qexp, raw)[0], inv(qexp))


def upright_waist(t, a):
    """Pod 1's T-pose sample with the tilt it has once the arms are down: raising the arms lifts the clothes and tips
    the waist pod (57 deg measured on 2026-12-22), and a skier's arms are down. Facing stays the T-pose's, as the legs'."""
    w, _, _, z = mul(t, inv(a))
    return mul(normalize((w, 0.0, 0.0, z)), a) if w or z else a


def mean(qs):
    """Chordal mean of unit quaternions: sign-align to the first, sum, normalise."""
    return normalize(tuple(map(sum, zip(*(align_sign(q, qs[0]) for q in qs)))))


class Live:
    def __init__(self):
        self.skel, self.nominal = skeleton.build_skeleton(), skeleton.default_qexp()
        self.qexp, self.ref = dict(self.nominal), None
        self.raw, self.bad = {}, {}                 # pod: (unit q, time) · pod: why its last sample was dropped
        self.poses, self.uncaptured = {}, {}        # pose: {pod: mean q} (squat: {pod: [q]}) · pose: [pods with no sample]
        self.capturing = None                       # {pose, start, end, samples {pod: [(t, q)]}, step (hub only), at, ms_left}
        self.note = None                            # why the watch's last capture was not used
        self.down = {}                              # shoulder_tilts with the arms down
        self.slow = {}                              # shoulder pod: (slow mean of its heading, time)
        self.tilt, self.arms, self.legs = {}, {}, {}  # mount quality: nominal tilt per pod · arm pods' · leg pods' report

    def on_imu(self, sid, q, now):
        u, why = check_raw(tuple(q))
        if u is None:
            self.bad[sid] = why
            self.raw.pop(sid, None)
            return
        self.bad.pop(sid, None)
        if sid in self.raw:
            u = align_sign(u, self.raw[sid][0])     # keep the sign continuous, as the offline loader does
        self.raw[sid] = (u, now)
        if self.capturing:
            self.capturing["samples"].setdefault(sid, []).append((now, u))

    def capture(self, pose, now):
        if pose not in POSES:
            raise ValueError(pose)
        start = now + READY_S
        self.capturing = {"pose": pose, "start": start, "end": start + POSES[pose], "samples": {}}

    def on_cal(self, step, ms_left, results, now):
        """One CAL_STATUS (hub.py): ms_left counts down the whole step; results are the steps' names (hub.CAL_RESULT)."""
        c = self.capturing
        if c and c.get("step") and step != c["step"]:
            r = results[c["step"] - 1]
            if c["step"] == 2 and results[0] == "not_reached":
                r = "not_reached"                   # the arms never left the T-pose
            why = "cancelled" if c["ms_left"] > HUB_END_S * 1000 else None if r == "good" else (r or "no result")
            if why:
                self.capturing, self.note = None, f"Watch step {c['step']} ({c['pose']}) {why}: not used"
                if results[0] not in (None, "good"):    # no T-pose: an older one with the new steps draws a bent figure
                    self.poses, self.ref = {}, None
            else:
                self._finish()
        if step in HUB_STEPS:
            c = self.capturing
            if not (c and c.get("step") == step):
                c = self.capturing = {"pose": HUB_STEPS[step][0], "step": step, "samples": {}}
            c["end"] = now + ms_left / 1000         # the hub's clock, refreshed at every status
            c["start"], c["at"], c["ms_left"] = c["end"] - HUB_STEPS[step][1], now, ms_left
            c["shown"] = c["end"] - HUB_HOLD_S[step]   # say "hold" when the watch does; only the last HOLD_S is kept

    def _finish(self):
        c, self.capturing = self.capturing, None
        pose, samples = c["pose"], {i: [u for t, u in ts if c["start"] <= t <= c["end"]] for i, ts in c["samples"].items()}
        samples = {i: qs for i, qs in samples.items() if qs}
        if c.get("step") and (pose == "tpose" or self.poses.get("tpose")):   # else the failed T-pose stays said
            self.note = None
        self.poses[pose] = samples if pose == "squat" else {i: mean(qs) for i, qs in samples.items()}
        self.uncaptured[pose] = [i for i in PODS if i not in samples]
        t, a, sq = (self.poses.get(p) for p in POSES)
        if not t:
            return                                  # arms down and squats wait for a T-pose
        q, self.tilt = dict(self.nominal), {}
        if a and 1 in t and 1 in a:
            tip = vangle(mount.gravity_in_chip(t[1]), mount.gravity_in_chip(a[1]))
            t = {**t, 1: upright_waist(t[1], a[1])}
            if tip > WAIST_TIP_DEG and not self.note:
                self.note = f"The waist pod tips {tip:.0f}° when your arms go up. Strap it tight to the hips, under the top."
        for i in t:
            if i in q:
                q[i], r = mount.tilt_only_mount(self.nominal[i], t[i])
                self.tilt[str(i)] = round(r["tilt_nominal_deg"], 1)
        if a:
            arms, report = mount.estimate_mounts(t, a, self.nominal)
            q.update({i: arms[i] for i, r in report.items() if not r["rejected"]})
            self.arms = {str(i): {"g12_deg": round(r["g12_deg"], 1), "rejected": r["rejected"],
                                  "delta_deg": None if r["delta_deg"] is None else round(r["delta_deg"], 1)}
                         for i, r in report.items()}
        if sq:
            legs, report = mount.leg_mounts(self.nominal, t, [{i: u} for i, qs in sq.items() for u in qs])
            q.update({i: legs[i] for i in report})  # a rejected pod gets its tilt-only mount, as above
            self.legs = {str(i): {"phi_deg": round(r["phi_deg"], 1), "frames": r["frames"], "rejected": r["rejected"],
                                  "spread_deg": None if r["spread_deg"] is None else round(r["spread_deg"], 1)}
                         for i, r in report.items()}
        self.qexp, self.ref = q, calibration.record_reference(t, q)
        self.down = shoulder_tilts(solve.solve_frame(a, self.ref, q, self.skel)["d"]) if a else {}
        self.slow = {}

    def shoulder_turns(self, d, now):
        """The headings less their slow mean: a high pass with TURN_TAU_S."""
        out = {}
        for i, r in shoulder_headings(d).items():
            c, t = self.slow.get(i, (r, now))
            c = r if now - t > TURN_GAP_S else c + (1 - exp(-(now - t) / TURN_TAU_S)) * wrap180(r - c)
            self.slow[i], out[i] = (c, now), wrap180(r - c)
        return out

    def bones(self, now):
        """The Live stage's bones from our solve (stage_bones), or None before a T-pose. In the watch's steps 1 and 2 a
        provisional figure, so the wearer sees themselves: the waist is drawn upright, as its tilt is known only after step 2."""
        raw = {i: q for i, (q, t) in self.raw.items() if now - t < STALE_S}
        step = (self.capturing or {}).get("step")
        if step == 1:                               # no reference yet: each pod's tilt by gravity on its nominal mount
            return stage_bones({i: I if i == 1 else tilt_only(self.nominal[i], q) for i, q in raw.items()})
        if not self.ref:
            return None
        if step == 2 and 1 in raw:
            raw[1] = upright_waist(raw[1], self.poses["tpose"][1]) if 1 in self.poses["tpose"] else raw[1]
        s = solve.solve_frame(raw, self.ref, self.qexp, self.skel)
        return lift_shoulders(stage_bones(fk.forward_kinematics(s["j"], self.skel)), shoulder_tilts(s["d"]),
                              self.shoulder_turns(s["d"], now), self.down)

    def frame(self, now):
        c = self.capturing
        if c and c.get("step") and now - c["at"] > HUB_GONE_S:
            self.capturing, self.note = None, f"Watch step {c['step']} ({c['pose']}) stopped: not used"
        elif c and not c.get("step") and now >= c["end"]:
            self._finish()
        c = self.capturing
        raw = {i: q for i, (q, t) in self.raw.items() if now - t < STALE_S}
        j = self.ref and solve.solve_frame(raw, self.ref, self.qexp, self.skel)["j"]
        w = fk.forward_kinematics(j, self.skel) if j else {}
        pos = fk.joint_positions(w, self.skel) if j else {}
        got = {p: bool(self.poses.get(p)) for p in POSES}
        shown = c and c.get("shown", c["start"])
        ready = c and now < shown
        cal = {"capturing": c and c["pose"], "by": c and ("watch" if c.get("step") else "app"),
               "phase": c and ("ready" if ready else "hold"),
               "remaining_s": c and round(max(0.0, (shown if ready else c["end"]) - now), 1), "note": self.note,
               **got, "reference": "tpose" if self.ref else None,
               "tilt": self.tilt, "arms": self.arms, "legs": self.legs, "uncaptured": self.uncaptured}
        return {"type": "live_pose", "joints": {n: [round(c, 1) for c in p] for n, p in pos.items()},
                "turns": {str(i): [round(c, 4) for c in q] for i, q in w.items()},
                "missing": [i for i in PODS if i not in raw], "bad": {str(i): w for i, w in self.bad.items()}, "cal": cal}
