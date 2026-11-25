"""Live posture from our own raw-to-BVH chain (backend/raw2bvh, vendored from syntrak-motion; spec research/spec/raw2bvh.tex).

Keeps each pod's newest raw quaternion (hub-os IMU_RAW: chip -> world) and solves one frame on request (20 Hz, __main__):
  {"type": "live_pose", "joints": {joint name: [x, y, z] cm, Hips at 0}, "missing": [pod], "bad": {pod: reason}, "cal": {...}}
Body frame +X right, +Y up, +Z back (the body faces -Z). missing: pods with no fresh valid sample (not drawn, nor what hangs off them).
Calibration, command live_capture (pose "tpose" | "armsdown" | "squat"): the first two average CAPTURE_S of samples per pod.
The T-pose gives every pod's tilt from gravity (mount.tilt_only_mount) and the reference; arms down adds the arm pods' turn
(mount.estimate_mounts), as syntrak-motion research/tools/raw2bvh_replay.py measured_qexp. Squats record SQUAT_S of every
sample (2-3 slow squats) and add the leg pods' turn about the vertical (mount.leg_mounts; a pod whose spread is over 15 deg
keeps its tilt-only mount). Before a T-pose: nominal mounts, first full frame as reference.
"""
from backend.raw2bvh import calibration, fk, mount, skeleton, solve
from backend.raw2bvh.quaternion import align_sign, normalize
from backend.raw2bvh.sample_loader import check_raw

CAPTURE_S = 1.0
SQUAT_S = 8.0
POSES = {"tpose": CAPTURE_S, "armsdown": CAPTURE_S, "squat": SQUAT_S}
STALE_S = 0.5           # a pod not heard for this long is left out of the frame
PODS = range(1, 14)


def mean(qs):
    """Chordal mean of unit quaternions: sign-align to the first, sum, normalise."""
    return normalize(tuple(map(sum, zip(*(align_sign(q, qs[0]) for q in qs)))))


class Live:
    def __init__(self):
        self.skel, self.nominal = skeleton.build_skeleton(), skeleton.default_qexp()
        self.qexp, self.ref = dict(self.nominal), None
        self.raw, self.bad = {}, {}                 # pod: (unit q, time) · pod: why its last sample was dropped
        self.poses, self.uncaptured = {}, {}        # pose: {pod: mean q} (squat: {pod: [q]}) · pose: [pods with no sample]
        self.capturing = None                       # (pose, until, {pod: [q]})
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
            self.capturing[2].setdefault(sid, []).append(u)

    def capture(self, pose, now):
        if pose not in POSES:
            raise ValueError(pose)
        self.capturing = (pose, now + POSES[pose], {})

    def _finish(self):
        pose, _, samples = self.capturing
        self.capturing = None
        self.poses[pose] = samples if pose == "squat" else {i: mean(qs) for i, qs in samples.items()}
        self.uncaptured[pose] = [i for i in PODS if i not in samples]
        t, a, sq = (self.poses.get(p) for p in POSES)
        if not t:
            return                                  # arms down and squats wait for a T-pose
        q, self.tilt = dict(self.nominal), {}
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

    def frame(self, now):
        if self.capturing and now >= self.capturing[1]:
            self._finish()
        raw = {i: q for i, (q, t) in self.raw.items() if now - t < STALE_S}
        if self.ref is None and len(raw) == len(PODS):
            self.ref = calibration.record_reference(raw, self.qexp)
        j = solve.solve_frame(raw, self.ref or {}, self.qexp, self.skel)["j"]
        pos = fk.joint_positions(fk.forward_kinematics(j, self.skel), self.skel) if j else {}
        got = {p: bool(self.poses.get(p)) for p in POSES}
        cal = {"capturing": self.capturing and self.capturing[0], **got,
               "remaining_s": self.capturing and round(max(0.0, self.capturing[1] - now), 1),
               "reference": "tpose" if got["tpose"] else "first frame" if self.ref else None,
               "tilt": self.tilt, "arms": self.arms, "legs": self.legs, "uncaptured": self.uncaptured}
        return {"type": "live_pose", "joints": {n: [round(c, 1) for c in p] for n, p in pos.items()},
                "missing": [i for i in PODS if i not in raw], "bad": {str(i): w for i, w in self.bad.items()}, "cal": cal}
