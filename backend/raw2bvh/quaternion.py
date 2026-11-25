"""Pure quaternion and vector math. Quaternions are (w, x, y, z) tuples, Hamilton product.

Angles are in degrees at every public interface. A quaternion q turns a vector v by
q (x) (0, v) (x) q^-1, so mul(a, b) applies b first.
"""
import math


def mul(a, b):
    """Hamilton product a (x) b of two quaternions -> quaternion."""
    aw, ax, ay, az = a
    bw, bx, by, bz = b
    return (aw * bw - ax * bx - ay * by - az * bz,
            aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw)


def inv(q):
    """Inverse of a unit quaternion (conjugate) -> quaternion."""
    return (q[0], -q[1], -q[2], -q[3])


def norm(q):
    """Euclidean norm of a 4-tuple -> float."""
    return math.sqrt(sum(c * c for c in q))


def normalize(q):
    """Scale a quaternion to unit norm -> quaternion. Raises ValueError for the zero quaternion."""
    n = norm(q)
    if n == 0.0:
        raise ValueError("zero quaternion")
    return tuple(c / n for c in q)


def angle(q):
    """Rotation angle of q in degrees, 0..180 (q and -q give the same value)."""
    return math.degrees(2.0 * math.atan2(math.sqrt(q[1] ** 2 + q[2] ** 2 + q[3] ** 2), abs(q[0])))


def angle_between(a, b):
    """Angle in degrees between two rotations: angle(a^-1 (x) b)."""
    return angle(mul(inv(a), b))


def axis_angle(q):
    """(unit axis, angle in degrees 0..180) of a unit quaternion. Axis is (1,0,0) if angle is 0."""
    if q[0] < 0:
        q = tuple(-c for c in q)
    s = math.sqrt(q[1] ** 2 + q[2] ** 2 + q[3] ** 2)
    if s < 1e-15:
        return (1.0, 0.0, 0.0), 0.0
    return (q[1] / s, q[2] / s, q[3] / s), math.degrees(2.0 * math.atan2(s, q[0]))


def from_axis_angle(axis, deg):
    """Quaternion for a rotation of deg degrees about a (not necessarily unit) axis."""
    n = vnorm(axis)
    h = math.radians(deg) / 2.0
    s = math.sin(h) / n
    return (math.cos(h), axis[0] * s, axis[1] * s, axis[2] * s)


def rotate_vector(q, v):
    """Rotate 3-vector v by unit quaternion q -> 3-tuple."""
    p = mul(mul(q, (0.0, v[0], v[1], v[2])), inv(q))
    return (p[1], p[2], p[3])


def align_sign(q, prev):
    """Return q or -q, whichever has a non-negative dot product with prev (same rotation)."""
    return q if sum(a * b for a, b in zip(q, prev)) >= 0 else tuple(-c for c in q)


def to_matrix(q):
    """3x3 rotation matrix (list of rows) of a unit quaternion."""
    w, x, y, z = q
    return [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
            [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
            [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]


def from_matrix(m):
    """Unit quaternion of a 3x3 rotation matrix (list of rows), w >= 0."""
    t = m[0][0] + m[1][1] + m[2][2]
    if t > 0:
        s = 2.0 * math.sqrt(t + 1.0)
        q = (s / 4, (m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s)
    elif m[0][0] >= m[1][1] and m[0][0] >= m[2][2]:
        s = 2.0 * math.sqrt(1.0 + m[0][0] - m[1][1] - m[2][2])
        q = ((m[2][1] - m[1][2]) / s, s / 4, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s)
    elif m[1][1] >= m[2][2]:
        s = 2.0 * math.sqrt(1.0 + m[1][1] - m[0][0] - m[2][2])
        q = ((m[0][2] - m[2][0]) / s, (m[0][1] + m[1][0]) / s, s / 4, (m[1][2] + m[2][1]) / s)
    else:
        s = 2.0 * math.sqrt(1.0 + m[2][2] - m[0][0] - m[1][1])
        q = ((m[1][0] - m[0][1]) / s, (m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4)
    return normalize(q if q[0] >= 0 else tuple(-c for c in q))


def euler_yxz(q):
    """YXZ intrinsic Euler triple (ey, ex, ez) in degrees: q = qY(ey) (x) qX(ex) (x) qZ(ez)."""
    r = to_matrix(q)
    if abs(r[1][2]) > 1 - 1e-9:  # gimbal lock: ez = 0
        ex = math.asin(max(-1.0, min(1.0, -r[1][2])))
        return (math.degrees(math.atan2(-r[2][0], r[0][0])), math.degrees(ex), 0.0)
    return (math.degrees(math.atan2(r[0][2], r[2][2])),
            math.degrees(math.asin(-r[1][2])),
            math.degrees(math.atan2(r[1][0], r[1][1])))


def from_euler_yxz(e):
    """Inverse of euler_yxz: (ey, ex, ez) degrees -> unit quaternion."""
    ey, ex, ez = e
    return mul(mul(from_axis_angle((0, 1, 0), ey), from_axis_angle((1, 0, 0), ex)),
               from_axis_angle((0, 0, 1), ez))


def swing_twist(q, axis):
    """Split q = swing (x) twist, twist = the part about unit `axis`. Returns (swing, twist)."""
    d = q[1] * axis[0] + q[2] * axis[1] + q[3] * axis[2]
    n = math.hypot(q[0], d)
    twist = (1.0, 0.0, 0.0, 0.0) if n < 1e-12 else (q[0] / n, d * axis[0] / n, d * axis[1] / n, d * axis[2] / n)
    return mul(q, inv(twist)), twist


# --- 3-vector helpers -------------------------------------------------------------------

def dot(a, b):
    """Dot product of 3-vectors."""
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def cross(a, b):
    """Cross product of 3-vectors."""
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def vnorm(a):
    """Length of a 3-vector."""
    return math.sqrt(dot(a, a))


def vunit(a):
    """Unit vector along a 3-vector."""
    n = vnorm(a)
    return (a[0] / n, a[1] / n, a[2] / n)


def vangle(a, b):
    """Angle between two 3-vectors in degrees, 0..180."""
    return math.degrees(math.atan2(vnorm(cross(a, b)), dot(a, b)))
