"""Estimate a pod's mounting (chip -> body quaternion) from gravity (spec section "Mounting from the data").

Needs the T-pose raw quaternion (A1: body +Y is vertical there) and, for the full estimate, either a pose in
which a known body axis v of the segment points up (estimate_mounts, the arms; spec "Arms: two gravity
readings") or a pose that differs from the T-pose by a rotation about a known level body axis n (estimate_mount;
for the legs over a whole squat, leg_mounts, spec "Legs: the turn about the vertical from squats").
"""
from math import atan2, degrees, sqrt

from .quaternion import (angle_between, axis_angle, cross, dot, from_axis_angle, from_matrix, inv, mul, normalize,
                         rotate_vector, vangle, vnorm, vunit)

UP = (0.0, 1.0, 0.0)
# Body axis of the segment that points up with the arms hanging at the sides: +X for the left arm, -X for the right.
ARM_DOWN_UP = {10: (1.0, 0.0, 0.0), 12: (1.0, 0.0, 0.0), 11: (-1.0, 0.0, 0.0), 13: (-1.0, 0.0, 0.0)}


def gravity_in_chip(raw0):
    """g = raw(t0)^-1 rotating world up (0,0,1): the body's up axis in chip axes (Proposition g)."""
    return rotate_vector(inv(raw0), (0.0, 0.0, 1.0))


def movement_axis(raw0, rawk):
    """u: unit axis (chip frame, sign undetermined) of raw(t0)^-1 (x) raw(tk); None if no rotation."""
    ax, ang = axis_angle(mul(inv(raw0), rawk))
    return ax if ang > 1e-9 else None


def _smallest_rotation(a, b):
    """Quaternion of the smallest rotation taking unit vector a to unit vector b."""
    c = cross(a, b)
    if vnorm(c) < 1e-12:
        if dot(a, b) > 0:
            return (1.0, 0.0, 0.0, 0.0)
        p = cross(a, (1.0, 0.0, 0.0) if abs(a[0]) < 0.9 else (0.0, 1.0, 0.0))
        p = vunit(p)
        return (0.0, p[0], p[1], p[2])
    return normalize((1.0 + dot(a, b), c[0], c[1], c[2]))


def tilt_only_mount(qexp, raw0):
    """Gravity only: M = D (x) qexp with D the smallest rotation taking qexp g to body up. Returns (M, quality)."""
    g = gravity_in_chip(raw0)
    m = mul(_smallest_rotation(vunit(rotate_vector(qexp, g)), UP), qexp)
    return m, {"tilt_nominal_deg": vangle(rotate_vector(qexp, g), UP), "delta_deg": angle_between(qexp, m)}


def _triad(a, b):
    """Columns of the right-handed triad (a, unit(a x b), a x unit(a x b)) as a list of 3 vectors."""
    c2 = vunit(cross(a, b))
    return [a, c2, cross(a, c2)]


def _from_triads(body, chip):
    """Rotation matrix M = B C^T with M chip_k = body_k, as a quaternion."""
    m = [[sum(body[k][r] * chip[k][c] for k in range(3)) for c in range(3)] for r in range(3)]
    return from_matrix(m)


def estimate_mount(qexp, raw0, rawk, n, max_off=45.0):
    """TRIAD estimate of one pod's mounting from gravity (raw0) and a movement about body axis n (rawk).

    qexp: nominal quaternion (chooses the sign of u). Returns (M or None, quality dict with
    tilt_nominal_deg, gu_deg (angle g,u; should be 90), delta_deg (angle of M qexp^-1), rejected).
    The pose is rejected (M None) if |gu - 90| > max_off degrees or there is no rotation.
    """
    g = gravity_in_chip(raw0)
    q = {"tilt_nominal_deg": vangle(rotate_vector(qexp, g), UP)}
    u = movement_axis(raw0, rawk)
    q["gu_deg"] = None if u is None else vangle(g, u)
    if u is None or abs(q["gu_deg"] - 90.0) > max_off:
        q.update(rejected=True, delta_deg=None)
        return None, q
    body = _triad(UP, n)
    cands = [_from_triads(body, _triad(g, s)) for s in (u, tuple(-c for c in u))]
    m = min(cands, key=lambda c: angle_between(qexp, c))
    q.update(rejected=False, delta_deg=angle_between(qexp, m))
    return m, q


def gravity_pair_mount(qexp, raw0, rawk, v, max_off=20.0):
    """TRIAD from two gravity readings: body (+Y, v) <- chip (g at the T-pose raw0, g at rawk where axis v is up).

    qexp is only reported against. Returns (M or None, quality dict with tilt_nominal_deg, g12_deg (angle g1, g2;
    should be the angle between +Y and v, 90 for the arms), delta_deg (angle of M qexp^-1), rejected).
    Rejected (M None) if |g12 - angle(+Y, v)| > max_off degrees.
    """
    g1, g2 = gravity_in_chip(raw0), gravity_in_chip(rawk)
    q = {"tilt_nominal_deg": vangle(rotate_vector(qexp, g1), UP), "g12_deg": vangle(g1, g2)}
    if abs(q["g12_deg"] - vangle(UP, v)) > max_off:
        q.update(rejected=True, delta_deg=None)
        return None, q
    m = _from_triads(_triad(UP, v), _triad(g1, g2))
    q.update(rejected=False, delta_deg=angle_between(qexp, m))
    return m, q


def estimate_mounts(raw0_frame, rawk_frame, qexp, axes=ARM_DOWN_UP, max_off=20.0):
    """New qexp table: for each pod in `axes` ({imu: body axis v that points up in rawk_frame}) gravity_pair_mount
    from the T-pose frame and that frame ({imu: q}).

    Pods absent from either frame or rejected keep their qexp. Returns (table, {imu: quality}).
    """
    out, report = dict(qexp), {}
    for i, v in axes.items():
        if i in raw0_frame and i in rawk_frame:
            m, report[i] = gravity_pair_mount(qexp[i], raw0_frame[i], rawk_frame[i], v, max_off)
            if m is not None:
                out[i] = m
    return out, report


# Leg pods (spec "Legs: the turn about the vertical from squats"): pelvis sides, thighs, shins; all flex about body +X.
LEG_PODS = (2, 3, 4, 5, 6, 7)
X = (1.0, 0.0, 0.0)


def sequence_mount(qexp, raw0, raws, n=X, min_tilt=12.0):
    """Turn about the vertical of one pod from the T-pose value raw0 and a list of later values (a squat).

    Uses the frames whose tilt since the T-pose is at least max(min_tilt, half the largest tilt). Returns
    (M, {phi_deg, spread_deg, frames, max_tilt_deg, gu_deg (mean)}); M is the tilt-only mount when frames = 0.
    """
    m0 = tilt_only_mount(qexp, raw0)[0]
    g0 = gravity_in_chip(raw0)
    ts = [vangle(g0, gravity_in_chip(r)) for r in raws]
    thr = max(min_tilt, 0.5 * max(ts, default=0.0))
    phis, ws, gus = [], [], []
    for r, t in zip(raws, ts):
        if t < thr:
            continue
        m, q = estimate_mount(m0, raw0, r, n)                  # sign of the axis: the one nearer the tilt-only mount
        if m is None:
            continue
        d = mul(m, inv(m0))                                    # a turn about body +Y
        d = d if d[0] >= 0 else tuple(-c for c in d)
        phis.append(2 * degrees(atan2(d[2], d[0]))); ws.append(t); gus.append(q["gu_deg"])
    rep = {"frames": len(phis), "max_tilt_deg": max(ts, default=0.0)}
    if not phis:
        return m0, dict(rep, phi_deg=0.0, spread_deg=None, gu_deg=None)
    phi = sum(p * w for p, w in zip(phis, ws)) / sum(ws)
    spread = sqrt(sum(w * (p - phi) ** 2 for p, w in zip(phis, ws)) / sum(ws))
    return mul(from_axis_angle(UP, phi), m0), dict(rep, phi_deg=phi, spread_deg=spread, gu_deg=sum(gus) / len(gus))


def leg_mounts(qexp, tpose_raw, squat_raws, max_spread=15.0, min_frames=20, pods=LEG_PODS):
    """New qexp table: each leg pod gets gravity from the T-pose frame and its turn about the vertical from the
    squat frames (list of {imu: q}). A pod with fewer than min_frames usable frames or a spread above max_spread
    (deg) is rejected and keeps its tilt-only mount. Returns (table, {imu: sequence_mount quality + rejected}).
    """
    out, report = dict(qexp), {}
    for i in pods:
        if i not in tpose_raw:
            continue
        m, r = sequence_mount(qexp[i], tpose_raw[i], [f[i] for f in squat_raws if i in f])
        r["rejected"] = r["frames"] < min_frames or r["spread_deg"] > max_spread
        out[i], report[i] = (tilt_only_mount(qexp[i], tpose_raw[i])[0] if r["rejected"] else m), r
    return out, report
