from backend.pose.engine import unmirror, PoseEngine, BONE_NAMES


def test_unmirror_renames_sides_without_reflecting():
    out = unmirror({"UpperArm_L": (1, 0, 0, 0), "UpperArm_R": (0.9, 0.1, 0.2, 0.3), "Hips": (0.8, 0.1, 0.2, 0.3)})
    assert out["UpperArm_L"] == (0.9, 0.1, 0.2, 0.3)
    assert out["UpperArm_R"] == (1, 0, 0, 0)
    assert out["Hips"] == (0.8, 0.1, 0.2, 0.3)


def test_output_frame_contract(qapp):
    """+y up, the figure faces +z, its anatomical left is +x. The widget names bones by screen side
    (UpperArm_R sits at +x) and routes the wearer's left sensor there; we only rename."""
    import skeleton_qt3d_view as sk
    offset_x = {b[0]: b[2][0] for b in sk.BONES}
    assert offset_x["UpperArm_R"] > 0 and offset_x["UpperArm_L"] < 0
    eng = PoseEngine()
    out = eng.solve({10: [30.0, 20.0, 10.0]})          # S10 = wearer's left upper arm
    widget = {b.name: b.joint_transform.rotation() for b in eng.widget.bones}
    q = widget["UpperArm_R"]                            # the +x bone, the figure's anatomical left
    assert out["UpperArm_L"] == (q.scalar(), q.x(), q.y(), q.z())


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
