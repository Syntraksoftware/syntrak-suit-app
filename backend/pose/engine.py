"""Leo's pose algorithm, driven headless.

The algorithm lives inside skeleton_qt3d_view.Qt3DSkeletonWidget._update_poses, which writes each
bone's rotation into a Qt3D transform. We build the widget without showing it, stop its own timer,
and call it once per angle packet, then read the rotations back. No copy of the math, so Leo's
tuning reaches the backend as soon as he commits it.

The widget swaps left and right sensors (a mirror picture, figure facing the viewer). The app shows
true left/right, so unmirror() swaps the sides back and reflects across the sagittal plane.
Needs a QApplication (offscreen is fine) before PoseEngine() is created.
"""
import skeleton_qt3d_view as sk

BONE_NAMES = [b[0] for b in sk.BONES]
Quat = tuple[float, float, float, float]


def _other_side(name: str) -> str:
    if name.endswith("_L"):
        return name[:-2] + "_R"
    if name.endswith("_R"):
        return name[:-2] + "_L"
    return name


def unmirror(pose: dict[str, Quat]) -> dict[str, Quat]:
    """Mirror image -> true left/right: L<->R bone names, and (w, x, y, z) -> (w, x, -y, -z)."""
    return {_other_side(n): (w, x, -y, -z) for n, (w, x, y, z) in pose.items()}


class PoseEngine:
    def __init__(self):
        self.widget = sk.Qt3DSkeletonWidget()
        self.widget._update_timer.stop()          # we drive it, one solve per packet

    def solve(self, angles: dict) -> dict[str, Quat]:
        self.widget.update_angles({k: v for k, v in angles.items() if isinstance(k, int)})
        self.widget._update_poses()
        out = {}
        for bone in self.widget.bones:
            q = bone.joint_transform.rotation()
            out[bone.name] = (q.scalar(), q.x(), q.y(), q.z())
        return unmirror(out)
