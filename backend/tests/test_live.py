"""Our live chain (backend/live.py) on synthetic pods: raw = Z_i B0 D_i M_i (raw2bvh.tex eq. 1), each pod its own heading Z_i."""
import asyncio
import json
import random

from websockets.asyncio.client import connect

from backend.live import Live, CAPTURE_S
from backend.raw2bvh import fk, skeleton
from backend.raw2bvh.quaternion import from_axis_angle, mul, normalize
from backend.tests.test_server import recv, run

B0 = from_axis_angle((1, 0, 0), 90)                     # body +Y -> world +Z
I = (1.0, 0.0, 0.0, 0.0)
SKEL, NOMINAL = skeleton.build_skeleton(), skeleton.default_qexp()
rng = random.Random(3)
HEADING = {i: from_axis_angle((0, 0, 1), rng.uniform(-180, 180)) for i in range(1, 14)}
ARMS_DOWN = {10: from_axis_angle((0, 0, 1), 90), 12: from_axis_angle((0, 0, 1), 90),      # left arm: +X ends up up
             11: from_axis_angle((0, 0, 1), -90), 13: from_axis_angle((0, 0, 1), -90)}


def raws(d, m=NOMINAL):
    """{pod: raw q} for segment rotations d ({pod: q}, missing = identity) and true mounts m."""
    return {i: mul(HEADING[i], mul(B0, mul(d.get(i, I), m[i]))) for i in range(1, 14)}


def feed(live, frame, now, flip=False):
    for i, q in frame.items():
        live.on_imu(i, tuple(-c for c in q) if flip else q, now)


def close(a, b, tol=0.06):    # positions come rounded to 0.1 cm
    return all(abs(x - y) < tol for x, y in zip(a, b))


def test_first_full_frame_is_the_reference_then_joints_follow():
    live = Live()
    assert live.frame(0.0)["joints"] == {}                       # no hub: nothing to draw
    feed(live, raws({}), 0.0)
    m = live.frame(0.0)
    assert m["type"] == "live_pose" and m["missing"] == [] and m["cal"]["reference"] == "first frame"
    assert close(m["joints"]["Hand_Left"], (-74.8, 48.7, 0.0))   # T-pose: arms straight out
    assert len(m["joints"]) == 21                                # 17 BVH joints + 4 End Sites (toes, hands)
    feet = [m["joints"][n] for n in ("Heel_Left", "Toe_Left", "Heel_Right", "Toe_Right")]
    assert close(m["joints"]["Heel_Left"], (-10.5, -109.1, 5.0)) and close(m["joints"]["Toe_Left"], (-10.5, -109.1, -14.5))
    assert all(p[1] == min(q[1] for q in m["joints"].values()) for p in feet)   # flat sole: heel and toe on the floor
    knee = from_axis_angle((1, 0, 0), 70)
    d = {**ARMS_DOWN, 6: knee}                                   # arms down, left knee bent
    feed(live, raws(d), 0.05, flip=True)                         # sign flips change nothing
    m = live.frame(0.05)
    assert close(m["joints"]["Hand_Left"], (-20.5, -5.6, 0.0)) and close(m["joints"]["Hand_Right"], (20.5, -5.6, 0.0))
    w = {i: d.get(i, I) for i in range(1, 14)}
    for name, p in fk.joint_positions(w, SKEL).items():
        assert close(m["joints"][name], p), name


def test_bad_and_stale_pods_are_missing_with_what_hangs_off_them():
    live = Live()
    feed(live, raws({}), 0.0)
    live.frame(0.0)
    live.on_imu(4, (0.0, 0.0, 0.0, 0.0), 0.1)                    # left thigh offline
    feed(live, {i: q for i, q in raws({}).items() if i not in (4, 13)}, 1.0)   # right forearm goes quiet
    m = live.frame(1.0)
    assert m["missing"] == [4, 13] and m["bad"] == {"4": "offline (all zero)"}
    assert "Calf_Left" not in m["joints"] and "Hand_Right" not in m["joints"] and "Hand_Left" in m["joints"]


def test_capture_measures_the_arm_mounts():
    off = {i: normalize(mul(from_axis_angle((rng.random(), rng.random(), rng.random()), 15), NOMINAL[i])) for i in ARMS_DOWN}
    m_true = {**NOMINAL, **off}                                  # arm pods strapped 15 deg off the table
    live, t = Live(), 0.0

    def hold(d, pose):
        nonlocal t
        live.capture(pose, t)
        assert live.frame(t)["cal"]["capturing"] == pose
        end = t + CAPTURE_S + 0.1
        while t < end:
            feed(live, raws(d, m_true), t, flip=int(t * 20) % 2)
            t += 0.05
        return live.frame(t)

    hold({}, "tpose")
    m = hold(ARMS_DOWN, "armsdown")
    cal = m["cal"]
    assert cal["tpose"] and cal["armsdown"] and cal["reference"] == "tpose" and cal["uncaptured"] == {"tpose": [], "armsdown": []}
    assert set(cal["arms"]) == {"10", "11", "12", "13"}
    assert all(abs(r["g12_deg"] - 90) < 0.1 and not r["rejected"] for r in cal["arms"].values())
    assert close(m["joints"]["Hand_Left"], (-20.5, -5.6, 0.0), 0.06) and close(m["joints"]["Hand_Right"], (20.5, -5.6, 0.0), 0.06)


def test_live_capture_command(hub):
    async def t(server, url, suit):
        async with connect(url) as ws:
            await recv(ws)
            await ws.send(json.dumps({"cmd": "live_capture", "pose": "armsdown"}))
            await ws.send(json.dumps({"cmd": "live_capture", "pose": "squat"}))
            assert (await recv(ws))["source"] == "warn"            # an unknown pose is a bad command
            assert hub.live.capturing[0] == "armsdown"
    asyncio.run(run(t)(hub))
