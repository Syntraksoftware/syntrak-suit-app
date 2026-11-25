"""bvh_player reads both hub BVH layouts (hub-os test/host/fixtures): 13 joints / 42 channels, and since hub-os 4e1fd6c
17 joints / 54 channels with an Ankle and a Heel (no pod) under each Calf. Channels are found by joint name, not position."""
import os

import pytest

from bvh_player import BVHPlayer

HERE = os.path.join(os.path.dirname(__file__), "fixtures")


@pytest.mark.parametrize("name, joints, channels, hip_right", [("bvh_42ch.bvh", 13, 42, 15), ("bvh_54ch_heel.bvh", 17, 54, 21)])
def test_both_layouts_load_and_map_the_same_pods(qapp, name, joints, channels, hip_right):
    p = BVHPlayer()
    p.load(os.path.join(HERE, name))
    assert (len(p.joints), p.num_channels, p.num_frames) == (joints, channels, 1536)
    assert p.joints["Hip_Right"].channel_start_idx == hip_right
    angles = p.get_frame_angles(0)
    assert sorted(angles) == list(range(2, 14))                  # every pod but the root; Ankle and Heel map to none
    p.set_retarget(True)
    assert sorted(p.get_frame_angles_retargeted(0)) == sorted(angles)


def test_heel_offset_is_its_own_not_the_toe_end_site(qapp):
    p = BVHPlayer()
    p.load(os.path.join(HERE, "bvh_54ch_heel.bvh"))
    heel = p.joints["Heel_Left"].offset
    assert (heel.x(), heel.y(), heel.z()) == (0.0, -8.0, 5.0)
    assert p.joints["Heel_Left"].parent.name == "Ankle_Left" and p.joints["Ankle_Left"].parent.name == "Calf_Left"
    assert list(p.frame_data[0][21:24]) == [36.00, 12.21, -14.61]   # Hip_Right's channels follow the left foot's six
