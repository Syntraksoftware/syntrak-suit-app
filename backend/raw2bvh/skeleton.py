"""Static skeleton definition (requirements 2.1, 2.2, 2.3, 4.2, 4.4). Offsets in cm, body frame +X right, +Y up, +Z back."""
from .quaternion import normalize

# (BVH name, IMU id or None (no pod), parent name, offset (x, y, z) cm); depth-first BVH order, as hub-os bvh_format.c.
# Each pod's rotation sits where its segment starts (spec "The tree"); a joint with no pod and no children is an
# End Site (Shoulders are leaves with a pod, no End Site); the Ankles and Heels have no pod, their rotation is identity, so the foot follows the shin. The heel sits 8 cm
# below and 5 cm behind the ankle, level with the toe, so the sole draws flat.
_JOINTS = [
    ("Hips", 1, None, (0.0, 0.0, 0.0)),
    ("Hip_Left", 2, "Hips", (-10.5, -8.8, 0.0)),
    ("Thigh_Left", 4, "Hip_Left", (0.0, 0.0, 0.0)),
    ("Calf_Left", 6, "Thigh_Left", (0.0, -45.6, 0.0)),
    ("Ankle_Left", None, "Calf_Left", (0.0, -46.7, 0.0)),
    ("Heel_Left", None, "Ankle_Left", (0.0, -8.0, 5.0)),
    ("Toe_Left", None, "Heel_Left", (0.0, 0.0, -19.5)),
    ("Hip_Right", 3, "Hips", (10.5, -8.8, 0.0)),
    ("Thigh_Right", 5, "Hip_Right", (0.0, 0.0, 0.0)),
    ("Calf_Right", 7, "Thigh_Right", (0.0, -45.6, 0.0)),
    ("Ankle_Right", None, "Calf_Right", (0.0, -46.7, 0.0)),
    ("Heel_Right", None, "Ankle_Right", (0.0, -8.0, 5.0)),
    ("Toe_Right", None, "Heel_Right", (0.0, 0.0, -19.5)),
    ("Shoulder_Left", 8, "Hips", (-4.9, 48.7, 0.0)),
    ("UpperArm_Left", 10, "Hips", (-20.5, 48.7, 0.0)),
    ("ForeArm_Left", 12, "UpperArm_Left", (-25.9, 0.0, 0.0)),
    ("Hand_Left", None, "ForeArm_Left", (-28.4, 0.0, 0.0)),
    ("Shoulder_Right", 9, "Hips", (4.9, 48.7, 0.0)),
    ("UpperArm_Right", 11, "Hips", (20.5, 48.7, 0.0)),
    ("ForeArm_Right", 13, "UpperArm_Right", (25.9, 0.0, 0.0)),
    ("Hand_Right", None, "ForeArm_Right", (28.4, 0.0, 0.0)),
]

# Segment-local long axis per IMU (spec section "Skeleton, long axes and BVH").
_LONG_AXIS = {1: (0, 1, 0), 2: (0, -1, 0), 3: (0, -1, 0), 4: (0, -1, 0), 5: (0, -1, 0),
              6: (0, -1, 0), 7: (0, -1, 0),
              8: (-1, 0, 0), 10: (-1, 0, 0), 12: (-1, 0, 0),
              9: (1, 0, 0), 11: (1, 0, 0), 13: (1, 0, 0)}

# Nominal chip -> body mounting (requirements 4.2) with S10, S11 from 4.4 (calibrated, as in the log).
_QEXP = {1: (0.7071, 0, 0, -0.7071),
         2: (0.5, -0.5, -0.5, 0.5), 4: (0.5, -0.5, -0.5, 0.5), 6: (0.5, -0.5, -0.5, 0.5),
         3: (0.5, -0.5, 0.5, -0.5), 5: (0.5, -0.5, 0.5, -0.5), 7: (0.5, -0.5, 0.5, -0.5),
         8: (0.7071, -0.7071, 0, 0), 9: (0.7071, -0.7071, 0, 0),
         10: (0.8698, -0.4889, -0.0475, 0.0475), 11: (0.8677, -0.4949, 0.0333, -0.0333),
         12: (0.7071, -0.7071, 0, 0), 13: (0.7071, -0.7071, 0, 0)}


def build_skeleton():
    """List of joint dicts {name, imu (None: no pod), parent (name or None), offset (cm)}, parents first."""
    return [{"name": n, "imu": i, "parent": p, "offset": o} for n, i, p, o in _JOINTS]


def default_qexp():
    """Fresh dict {imu: unit quaternion chip -> body}: the nominal table with S10, S11 calibrated."""
    return {i: normalize(q) for i, q in _QEXP.items()}


def pod_joints(skel):
    """The joints that carry a pod (not Ankles or End Sites), in skeleton order."""
    return [j for j in skel if j["imu"] is not None]


def parent_of(skel, imu):
    """IMU id of the parent pod of pod `imu`, or None for the root."""
    by_name = {j["name"]: j for j in skel}
    p = next(j["parent"] for j in skel if j["imu"] == imu)
    return None if p is None else by_name[p]["imu"]


def local_axis(imu):
    """Long axis of the segment of pod `imu`, unit vector in the segment (body) frame."""
    return _LONG_AXIS[imu]


def is_end_site(skel, jt):
    """True for a joint with no pod and no children (BVH End Site: offset only, no channels)."""
    return jt["imu"] is None and not any(j["parent"] == jt["name"] for j in skel)
