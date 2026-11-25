"""Forward kinematics: world segment orientations, long axes and joint positions (spec eq. 5)."""
from .quaternion import mul, rotate_vector
from .skeleton import local_axis, parent_of, pod_joints


def forward_kinematics(j, skel):
    """W_root = j_root, W_c = W_p (x) j_c. j: {imu: quaternion}; returns {imu: W} for pods whose chain is present."""
    w = {}
    for jt in pod_joints(skel):
        i = jt["imu"]
        p = parent_of(skel, i)
        if i in j and (p is None or p in w):
            w[i] = j[i] if p is None else mul(w[p], j[i])
    return w


def segment_world_axis(w, imu):
    """World (body-axes) unit vector of the long axis of segment `imu`: W_i rotated local axis."""
    return rotate_vector(w[imu], local_axis(imu))


def joint_positions(w, skel):
    """{joint name: (x, y, z) cm}, p_root = 0, p_c = p_p + R_p o_c, R = W of the joint's pod; a joint with no pod
    (Ankle, End Site) takes its parent's R. Joints whose parent chain is missing in w are left out.
    """
    pos, rot = {}, {}
    for jt in skel:
        n, p = jt["name"], jt["parent"]
        if p is None:
            pos[n] = (0.0, 0.0, 0.0)
        elif p in rot:
            pos[n] = tuple(a + b for a, b in zip(pos[p], rotate_vector(rot[p], jt["offset"])))
        else:
            continue
        if jt["imu"] is None:
            rot[n] = rot[p]
        elif jt["imu"] in w:
            rot[n] = w[jt["imu"]]
    return pos
