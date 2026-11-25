"""T-pose reference: record it, subtract it (spec eq. 2 and 3). Pure functions; the reference is passed in."""
from .quaternion import inv, mul


def align_to_segment(raw, qexp):
    """s = raw (x) qexp^-1: segment orientation in the pod's world (eq. 2). Quaternions in, quaternion out."""
    return mul(raw, inv(qexp))


def record_reference(raw_frame, qexp):
    """Reference from the T-pose frame: {imu: s_i(t0)} for every pod present in raw_frame ({imu: q}) and qexp."""
    return {i: align_to_segment(q, qexp[i]) for i, q in raw_frame.items() if i in qexp}


def subtract_reference(s, s0):
    """d = s0^-1 (x) s: rotation since the T-pose, in body axes (eq. 3). Removes the pod's private heading."""
    return mul(inv(s0), s)
