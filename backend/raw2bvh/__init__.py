"""raw pod quaternions (13-sensor suit) -> joint rotations -> BVH. Standard library only. STABLE INTERFACE.

Conventions: quaternions are (w, x, y, z) tuples (Hamilton), vectors 3-tuples, angles in degrees, offsets
in cm, body frame +X right, +Y up, +Z back. IMU ids are ints 1..13. See research/spec/raw2bvh.tex.

    from research.raw2bvh import sample_loader, skeleton, calibration, solve, fk, mount, bvh_writer
    from research.raw2bvh import quaternion as Q

(a) load frames from a log (.gz or plain UTF-8):
    frames = sample_loader.load_frames(path, numbers=None)      # numbers: optional set of frame numbers
    -> list of {"frame": int, "ts_ms": int, "raw": {imu: unit q}, "rejected": {imu: reason}, "log": {imu: {col: tuple}}}
    "raw" holds validated, normalised, sign-continuous values (offline/zero or bad-norm pods are only in
    "rejected"); "log" the printed columns as read (raw, corr, relPre, relAl, rel, e, eAl).
    sample_loader.load_raw_frame(path, n) gives one frame; for hand-made data use
    sample_loader.check_raw(q) -> (unit q or None, reason).
(b) default qexp table (nominal, S10/S11 calibrated as in the requirements):
    skel = skeleton.build_skeleton(); qexp = skeleton.default_qexp()      # {imu: chip->body q}
    skel is a list of {"name", "imu" (None = no pod: Ankle or End Site), "parent" (name), "offset"}; skeleton.local_axis(imu).
(c) record the reference (T-pose frame):
    ref = calibration.record_reference(tpose_raw, qexp)                   # tpose_raw: {imu: q}
(d) solve a frame:
    res = solve.solve_frame(raw, ref, qexp, skel)  # {"d": {imu: q}, "j": {imu: q}, "missing": [imu]}
    j = joint rotation (child against parent, root j = d_1; what BVH holds), d = segment rotation since T-pose.
    w = fk.forward_kinematics(res["j"], skel)                              # {imu: world segment q}; w == d
(e) long axes and positions:
    fk.segment_world_axis(w, imu) -> unit vector;   fk.joint_positions(w, skel) -> {joint name: (x, y, z) cm}
(f) estimate mounts (arms by default, from two gravity readings: T-pose and arms hanging at the sides):
    qexp2, report = mount.estimate_mounts(tpose_raw, armsdown_raw, qexp, axes=mount.ARM_DOWN_UP, max_off=20.0)
    axes = {imu: body axis v of the segment that points up in the second frame}; report[imu] = {tilt_nominal_deg,
    g12_deg (angle between the two gravity readings, 90 for the arms), delta_deg, rejected}; a rejected pod keeps
    its qexp. Single pod: mount.gravity_pair_mount(qexp_i, raw0_i, rawk_i, v) -> (q or None, quality);
    movement about a level body axis n: mount.estimate_mount(qexp_i, raw0_i, rawk_i, n) -> (q or None, quality);
    gravity only: mount.tilt_only_mount(qexp_i, raw0_i) -> (q, quality).
    legs (S2..S7, flexion about +X) from 2-3 squats after the T-pose:
    qexp3, report = mount.leg_mounts(qexp, tpose_raw, squat_raws, max_spread=15.0, min_frames=20)
    squat_raws = list of {imu: q}; report[imu] = {phi_deg (turn about the vertical against the tilt-only mount),
    spread_deg, frames, max_tilt_deg, gu_deg, rejected}; a rejected pod (spread > max_spread or fewer than
    min_frames frames) gets its tilt-only mount. Single pod: mount.sequence_mount(qexp_i, raw0_i, raws_i) -> (q, stats).
(g) export BVH:
    text = bvh_writer.export_bvh(path, skel, [res["j"], ...], frame_time=1/60)   # one {imu: j} dict per frame
    bvh_writer.read_bvh(text) parses it back (counts and per-joint rotations).
Demo and tests: python3 -m research.raw2bvh.demo_test [out.bvh] [--log LOGFILE]
"""
