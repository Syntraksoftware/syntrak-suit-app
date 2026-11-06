from backend.pose.engine import unmirror, PoseEngine, BONE_NAMES


def test_unmirror_swaps_sides_and_reflects():
    out = unmirror({"UpperArm_L": (1, 0, 0, 0), "UpperArm_R": (0.9, 0.1, 0.2, 0.3), "Hips": (0.8, 0.1, 0.2, 0.3)})
    assert out["UpperArm_L"] == (0.9, 0.1, -0.2, -0.3)
    assert out["UpperArm_R"] == (1, 0, 0, 0)
    assert out["Hips"] == (0.8, 0.1, -0.2, -0.3)


def test_engine_returns_every_bone(qapp):
    pose = PoseEngine().solve({})
    assert set(pose) == set(BONE_NAMES) and len(BONE_NAMES) == 19
    for w, x, y, z in pose.values():
        assert abs(w * w + x * x + y * y + z * z - 1) < 1e-4


def test_left_sensor_moves_left_bones_only(qapp):   # true left/right after the widget's mirror swap
    rest = PoseEngine().solve({})
    moved = PoseEngine().solve({10: [30.0, 20.0, 10.0]})   # S10 = wearer's left upper arm
    assert moved["UpperArm_L"] != rest["UpperArm_L"]
    assert moved["UpperArm_R"] == rest["UpperArm_R"]


def test_frame_cnt_key_is_ignored(qapp):
    assert PoseEngine().solve({"frame_cnt": 7, 1: [0.0, 0.0, 0.0]}) is not None
