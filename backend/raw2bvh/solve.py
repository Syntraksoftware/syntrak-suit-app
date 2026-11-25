"""One frame: raw quaternions -> segment rotations d and joint rotations j (spec eq. 2 to 4)."""
from .calibration import align_to_segment, subtract_reference
from .quaternion import inv, mul
from .skeleton import parent_of, pod_joints


def relative_joint(d_parent, d_child):
    """j = d_parent^-1 (x) d_child: child against parent (eq. 4). Pass d_parent=None for the root (j = d)."""
    return d_child if d_parent is None else mul(inv(d_parent), d_child)


def solve_frame(raw_frame, ref, qexp, skel):
    """Solve one frame.

    raw_frame: {imu: unit quaternion} (valid pods only); ref: {imu: s_i(t0)} from
    calibration.record_reference; qexp: {imu: chip -> body quaternion}; skel: skeleton.build_skeleton().
    Returns {"d": {imu: q}, "j": {imu: q}, "missing": [imu, ...]}. A pod without a raw value or a
    reference, or whose parent has none, gets no joint (missing); its descendants neither.
    """
    d = {}
    for i, q in raw_frame.items():
        if i in qexp and i in ref:
            d[i] = subtract_reference(align_to_segment(q, qexp[i]), ref[i])
    j, missing = {}, []
    for jt in pod_joints(skel):  # parents come first
        i = jt["imu"]
        p = parent_of(skel, i)
        if i in d and (p is None or p in j):
            j[i] = relative_joint(None if p is None else d[p], d[i])
        else:
            missing.append(i)
    return {"d": d, "j": j, "missing": missing}
