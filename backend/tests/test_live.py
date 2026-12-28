"""Our live chain (backend/live.py) on synthetic pods: raw = Z_i B0 D_i M_i (raw2bvh.tex eq. 1), each pod its own heading Z_i."""
import asyncio
import json
import random

from websockets.asyncio.client import connect

import math

from backend.live import Live, READY_S, HOLD_S, SQUAT_S
from backend.raw2bvh import fk, mount, skeleton
from backend.raw2bvh.quaternion import angle_between, from_axis_angle, mul, normalize
from backend.tests.test_hubos import cal as cal_status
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


def hold(live, d, pose, t, m=NOMINAL, ready=None):
    """Press Capture at t, show `ready` (default d) while counting down and d while holding; returns the frame after."""
    live.capture(pose, t)
    end = t + READY_S + (SQUAT_S if pose == "squat" else HOLD_S) + 0.1
    while t < end:
        feed(live, raws(d if t >= live.capturing["start"] or ready is None else ready, m), t, flip=int(t * 20) % 2)
        t += 0.05
    return live.frame(t)


def test_no_figure_before_a_tpose_then_joints_follow():
    live = Live()
    assert live.frame(0.0)["joints"] == {}                       # no hub: nothing to draw
    feed(live, raws({}), 0.0)
    m = live.frame(0.0)
    assert m["joints"] == {} and m["missing"] == [] and m["cal"]["reference"] is None    # no T-pose: no figure
    m = hold(live, {}, "tpose", 0.0)
    assert m["type"] == "live_pose" and m["missing"] == [] and m["cal"]["reference"] == "tpose"
    assert close(m["joints"]["Hand_Left"], (-74.8, 48.7, 0.0))   # T-pose: arms straight out
    assert len(m["joints"]) == 21                                # 17 BVH joints + 4 End Sites (toes, hands)
    feet = [m["joints"][n] for n in ("Heel_Left", "Toe_Left", "Heel_Right", "Toe_Right")]
    assert close(m["joints"]["Heel_Left"], (-10.5, -109.1, 5.0)) and close(m["joints"]["Toe_Left"], (-10.5, -109.1, -14.5))
    assert all(p[1] == min(q[1] for q in m["joints"].values()) for p in feet)   # flat sole: heel and toe on the floor
    knee = from_axis_angle((1, 0, 0), 70)
    d = {**ARMS_DOWN, 6: knee}                                   # arms down, left knee bent
    feed(live, raws(d), 9.0, flip=True)                          # sign flips change nothing
    m = live.frame(9.0)
    assert close(m["joints"]["Hand_Left"], (-20.5, -5.6, 0.0)) and close(m["joints"]["Hand_Right"], (20.5, -5.6, 0.0))
    w = {i: d.get(i, I) for i in range(1, 14)}
    for name, p in fk.joint_positions(w, SKEL).items():
        assert close(m["joints"][name], p), name
    each = {i: from_axis_angle((i % 3 == 0, i % 3 == 1, i % 3 == 2), 5 * i) for i in range(1, 14)}   # all 13, every axis
    feed(live, raws(each), 9.1)
    turns = live.frame(9.1)["turns"]
    assert len(turns) == 13 and all(angle_between(turns[str(i)], q) < 0.02 for i, q in each.items())


def test_bad_and_stale_pods_are_missing_with_what_hangs_off_them():
    live = Live()
    hold(live, {}, "tpose", 0.0)
    live.on_imu(4, (0.0, 0.0, 0.0, 0.0), 9.1)                    # left thigh offline
    feed(live, {i: q for i, q in raws({}).items() if i not in (4, 13)}, 10.0)  # right forearm goes quiet
    m = live.frame(10.0)
    assert m["missing"] == [4, 13] and m["bad"] == {"4": "offline (all zero)"}
    assert "Calf_Left" not in m["joints"] and "Hand_Right" not in m["joints"] and "Hand_Left" in m["joints"]


def test_capture_measures_the_arm_mounts():
    off = {i: normalize(mul(from_axis_angle((rng.random(), rng.random(), rng.random()), 15), NOMINAL[i])) for i in ARMS_DOWN}
    m_true = {**NOMINAL, **off}                                  # arm pods strapped 15 deg off the table
    live = Live()
    hold(live, {}, "tpose", 0.0, m_true)
    m = hold(live, ARMS_DOWN, "armsdown", 10.0, m_true)
    cal = m["cal"]
    assert cal["tpose"] and cal["armsdown"] and cal["reference"] == "tpose" and cal["uncaptured"] == {"tpose": [], "armsdown": []}
    assert set(cal["arms"]) == {"10", "11", "12", "13"}
    assert all(abs(r["g12_deg"] - 90) < 0.1 and not r["rejected"] for r in cal["arms"].values())
    assert close(m["joints"]["Hand_Left"], (-20.5, -5.6, 0.0), 0.06) and close(m["joints"]["Hand_Right"], (20.5, -5.6, 0.0), 0.06)


def test_countdown_then_hold_and_only_the_hold_counts():
    live = Live()
    live.capture("tpose", 0.0)
    assert {k: live.frame(1.0)["cal"][k] for k in ("capturing", "by", "phase", "remaining_s")} == \
        {"capturing": "tpose", "by": "app", "phase": "ready", "remaining_s": 2.0}
    assert {k: live.frame(3.5)["cal"][k] for k in ("phase", "remaining_s")} == {"phase": "hold", "remaining_s": 1.5}
    live = Live()
    m = hold(live, {}, "tpose", 0.0, ready=ARMS_DOWN)            # arms still down while counting down: ignored
    assert m["cal"]["capturing"] is None and m["cal"]["tpose"]
    feed(live, raws({}), 9.0)
    assert close(live.frame(9.0)["joints"]["Hand_Left"], (-74.8, 48.7, 0.0))
    live.capture("squat", 0.0)
    assert live.frame(0.0)["cal"]["remaining_s"] == READY_S and live.frame(READY_S)["cal"]["remaining_s"] == SQUAT_S


def squat(th, axis=(1, 0, 0)):
    """Segment rotations at flexion th (deg): pelvis sides, thighs and shins about the hinge axis (body +X)."""
    return {2: from_axis_angle(axis, th / 3), 3: from_axis_angle(axis, th / 3), 4: from_axis_angle(axis, th),
            5: from_axis_angle(axis, th), 6: from_axis_angle(axis, -th / 2), 7: from_axis_angle(axis, -th / 2)}


def calibrate_with_squats(m_true, axis=lambda t: (1, 0, 0)):
    live, t = Live(), 10.0
    hold(live, {}, "tpose", 0.0, m_true)
    live.capture("squat", t)
    start = t = t + READY_S
    while t < start + SQUAT_S + 0.1:                             # two slow squats to 70 deg
        feed(live, raws(squat(70 * math.sin(math.pi * (t - start) / (SQUAT_S / 2)) ** 2, axis(t)), m_true), t)
        t += 0.05
    return live, live.frame(t)


def test_squats_measure_the_leg_mounts():
    turn = {2: -25, 3: 27, 4: -9, 5: 4, 6: -9, 7: 17}            # the bench's turns about the vertical
    m_true = {**NOMINAL, **{i: mul(from_axis_angle((0, 1, 0), d), mul(from_axis_angle((0.6, 0, 0.8), 6), NOMINAL[i]))
                            for i, d in turn.items()}}
    live, m = calibrate_with_squats(m_true)
    cal = m["cal"]
    assert cal["squat"] and cal["remaining_s"] is None and set(cal["legs"]) == {"2", "3", "4", "5", "6", "7"}
    assert all(not r["rejected"] and r["spread_deg"] < 0.1 and r["frames"] >= 20 for r in cal["legs"].values())
    assert all(angle_between(live.qexp[i], m_true[i]) < 1e-6 for i in turn)
    feed(live, raws(squat(70), m_true), 99.0)                    # a squat now draws as the true one
    m = live.frame(99.0)
    w = {i: squat(70).get(i, I) for i in range(1, 14)}
    for name, p in fk.joint_positions(w, SKEL).items():
        assert close(m["joints"][name], p), name


def test_squats_with_no_steady_axis_are_rejected():
    rnd = random.Random(5)
    live, m = calibrate_with_squats(NOMINAL, axis=lambda t: (math.cos(b := rnd.uniform(-1, 1)), 0, math.sin(b)))
    t0 = live.poses["tpose"]
    assert all(r["rejected"] and r["spread_deg"] > 15 for r in m["cal"]["legs"].values())
    assert all(angle_between(live.qexp[i], mount.tilt_only_mount(NOMINAL[i], t0[i])[0]) < 1e-9 for i in range(2, 8))


def test_live_capture_command(hub):
    async def t(server, url, suit):
        async with connect(url) as ws:
            await recv(ws)
            await ws.send(json.dumps({"cmd": "live_capture", "pose": "armsdown"}))
            await ws.send(json.dumps({"cmd": "live_capture", "pose": "handstand"}))
            assert (await recv(ws))["source"] == "warn"            # an unknown pose is a bad command
            assert hub.live.capturing["pose"] == "armsdown"
    asyncio.run(run(t)(hub))


def watch(hub, t, step, pose_at, m, results=(0, 0, 0), stop_ms=0):
    """Hub step `step` from t: CAL_STATUS at 5 Hz on the hub's clock (8, 8, 25 s), the pods at 20 Hz showing pose_at(elapsed)."""
    n = 25.0 if step == 3 else 8.0
    for k in range(int((n - stop_ms / 1000) * 20)):
        e = k / 20
        if k % 4 == 0:
            hub.on_cal_status(cal_status(step, round((n - e) * 1000), 0x1FFF, 0, 0, results), now=t + e)
        hub.on_imu({i: {"quat": list(q)} for i, q in raws(pose_at(e), m).items()}, now=t + e)
    return t + n


def test_the_watchs_calibration_captures_the_last_2_s_of_each_hold_and_the_squats(hub):
    off = {i: normalize(mul(from_axis_angle((rng.random(), rng.random(), rng.random()), 15), NOMINAL[i])) for i in ARMS_DOWN}
    turn = {2: -25, 3: 27, 4: -9, 5: 4, 6: -9, 7: 17}
    m_true = {**NOMINAL, **off, **{i: mul(from_axis_angle((0, 1, 0), d), NOMINAL[i]) for i, d in turn.items()}}
    live = hub.live
    t = watch(hub, 0.0, 1, lambda e: {} if e >= 5.9 else ARMS_DOWN, m_true)    # T-pose only in the last 2 s
    c = live.frame(t)["cal"]
    assert c["capturing"] == "tpose" and c["by"] == "watch" and not c["tpose"]
    t = watch(hub, t, 2, lambda e: ARMS_DOWN if e >= 5.9 else {}, m_true, (1, 0, 0))
    assert live.poses["tpose"] and live.frame(t)["joints"]                     # a figure from the T-pose on
    t = watch(hub, t, 3, lambda e: squat(70 * math.sin(math.pi * e / 6) ** 2), m_true, (1, 1, 0))
    hub.on_cal_status(cal_status(0, 0, 0x1FFF, 0, 3, (1, 1, 1)), now=t)
    c = live.frame(t)["cal"]
    assert c["tpose"] and c["armsdown"] and c["squat"] and c["capturing"] is None and c["note"] is None
    assert all(abs(r["g12_deg"] - 90) < 0.1 and not r["rejected"] for r in c["arms"].values())
    assert all(not r["rejected"] for r in c["legs"].values())
    assert all(angle_between(live.qexp[i], m_true[i]) < 1e-6 for i in [*off, *turn])


def test_a_moved_cancelled_or_dropped_watch_step_is_not_used(hub):
    live = hub.live
    hold(live, {}, "tpose", 0.0)
    assert live.ref
    t = watch(hub, 10.0, 1, lambda e: ARMS_DOWN, NOMINAL)
    hub.on_cal_status(cal_status(2, 8000, 0x1FFF, 0, 0, (2, 0, 0)), now=t)       # step 1: moved
    assert not live.ref and not live.poses                                       # and no older T-pose in its place
    assert live.frame(t)["cal"]["note"] == "Watch step 1 (tpose) moved: not used"
    hub.on_cal_status(cal_status(0, 0, 0x1FFF, 0, 0, (2, 0, 0)), now=t + 4)      # cancelled in step 2's hold
    assert live.capturing is None and "armsdown" not in live.poses
    assert live.frame(t + 4)["cal"]["note"] == "Watch step 2 (armsdown) cancelled: not used"
    watch(hub, 20.0, 3, lambda e: {}, NOMINAL, stop_ms=20000)                     # the hub goes quiet
    assert live.frame(25.0)["cal"]["capturing"] == "squat"
    assert live.frame(26.2)["cal"]["note"] == "Watch step 3 (squat) stopped: not used" and "squat" not in live.poses


def test_a_failed_t_pose_stays_said_and_its_redo_completes_the_calibration(hub):
    live, down = hub.live, lambda e: ARMS_DOWN
    t = watch(hub, 0.0, 1, down, NOMINAL)
    t = watch(hub, t, 2, down, NOMINAL, (2, 0, 0))
    t = watch(hub, t, 3, lambda e: squat(70 * math.sin(math.pi * e / 6) ** 2), NOMINAL, (2, 1, 0))
    hub.on_cal_status(cal_status(0, 0, 0x1FFF, 0, 3, (2, 1, 1)), now=t)
    assert not live.ref and live.note == "Watch step 1 (tpose) moved: not used"
    t = watch(hub, t + 5, 1, lambda e: {}, NOMINAL, (0, 1, 1))
    hub.on_cal_status(cal_status(0, 0, 0x1FFF, 0, 0, (1, 1, 1)), now=t)
    assert live.ref and live.note is None and live.arms and live.legs


def test_a_waist_pod_tipped_by_raised_arms_does_not_lean_the_figure(hub):
    """2026-12-22: the top rides up in the T-pose and tips pod 1 by 57 deg; the figure then stood leaning back."""
    live, tip, turn = hub.live, from_axis_angle((1, 0, 0), 57), from_axis_angle((0, 1, 0), 40)
    t = watch(hub, 0.0, 1, lambda e: {1: tip}, NOMINAL)
    t = watch(hub, t, 2, lambda e: {i: mul(turn, ARMS_DOWN.get(i, I)) for i in range(1, 14)}, NOMINAL, (1, 0, 0))
    feed(live, raws({i: ARMS_DOWN.get(i, I) for i in range(1, 14)}), t)
    b = live.bones(t)                                               # step 2 already shows the wearer, upright
    assert angle_between(b["Hips"], I) < 1e-6 and angle_between(b["UpperArm_L"], I) < 1e-6
    hub.on_cal_status(cal_status(3, 25000, 0x1FFF, 0, 0, (1, 1, 0)), now=t)
    assert "tips 57°" in live.note
    feed(live, raws({i: ARMS_DOWN.get(i, I) for i in range(1, 14)}), t)
    assert angle_between(live.bones(t)["Hips"], I) < 1e-6           # upright, facing as in the T-pose


def test_step_1_shows_the_wearer_by_gravity_before_any_reference(hub):
    """Any heading, nominal mounts: arms down, then out, and a bent knee are drawn as they are."""
    from backend.raw2bvh.quaternion import rotate_vector
    live = hub.live
    world = lambda b, n: rotate_vector(b[n], (0, -1, 0))            # noqa: E731  Hips is the identity
    hub.on_cal_status(cal_status(1, 8000, 0x1FFF, 0, 0, (0, 0, 0)), now=0.0)
    feed(live, raws({**ARMS_DOWN, 4: from_axis_angle((1, 0, 0), 60), 1: from_axis_angle((1, 0, 0), 57)}), 0.0)
    b = live.bones(0.0)
    assert angle_between(b["Hips"], I) < 1e-6 and close(world(b, "UpperArm_L"), (0, -1, 0), 1e-3)
    assert close(world(b, "Thigh_L"), (0, -0.5, 0.866), 1e-3)
    feed(live, raws({}), 0.1)
    b = live.bones(0.1)
    assert close(world(b, "UpperArm_L"), (1, 0, 0), 1e-3) and close(world(b, "UpperArm_R"), (-1, 0, 0), 1e-3)


def test_hub_os_live_stage_uses_our_solve_in_the_proxy_frame(hub):
    """Proxy frame (app/src/stage/proxy.js): +Y up, faces +Z, left at +X, limbs hang down (-Y) at rest."""
    from backend.raw2bvh.quaternion import rotate_vector
    hub.set_device("HW", "hub-os 0.3", "Suit", 90)
    pose = lambda t: hub.on_angles({1: [0.0, 0.0, 0.0], "frame_cnt": 1}, now=t)     # noqa: E731
    m = pose(0.0)
    assert m["source"] == "ours" and m["calibrated"] is False and m["bones"] == {}   # no T-pose: Calibrate first
    hold(hub.live, {}, "tpose", 0.0)
    world = lambda b, n: rotate_vector(b["Hips"], rotate_vector(b[n], (0, -1, 0)))  # noqa: E731  bone's world down
    feed(hub.live, raws({}), 9.0)
    b = pose(9.0)["bones"]
    assert close(world(b, "UpperArm_L"), (1, 0, 0), 1e-3) and close(world(b, "UpperArm_R"), (-1, 0, 0), 1e-3)  # out
    assert close(world(b, "Thigh_L"), (0, -1, 0), 1e-3)
    feed(hub.live, raws(ARMS_DOWN), 10.0)
    b = pose(10.0)["bones"]
    assert close(world(b, "UpperArm_L"), (0, -1, 0), 1e-3) and close(world(b, "ForeArm_R"), (0, -1, 0), 1e-3)  # down
    feed(hub.live, raws(squat(90)), 11.0)
    b = pose(11.0)["bones"]
    assert close(world(b, "Thigh_L"), (0, 0, 1), 1e-3) and close(world(b, "Thigh_R"), (0, 0, 1), 1e-3)  # thighs forward
    assert {"Hips", "Thigh_L", "Shin_L", "UpperArm_L", "ForeArm_L"} <= set(b) and "Hand_L" not in b    # hands follow


def test_the_shoulders_lift_with_their_pods_and_the_arms_stay_put(hub):
    """Pods 8, 9 tip 35 and 70 deg when the arms go down (as measured 2026-12-28): each side is scaled by its own."""
    from backend.raw2bvh.quaternion import rotate_vector
    live, z = hub.live, lambda deg: from_axis_angle((0, 0, 1), deg)                  # noqa: E731
    pose = lambda k: {**ARMS_DOWN, 8: z(35 * k), 9: z(-70 * k)}                       # noqa: E731  k: 1 down, 0 T-pose
    hold(live, {}, "tpose", 0.0)
    feed(live, raws(pose(1)), 9.0)
    assert "Shoulder_L" not in live.bones(9.0)                      # no arms down captured: not known, not drawn
    hold(live, pose(1), "armsdown", 10.0)

    def lifts(d, t):
        feed(live, raws(d), t)
        b = live.bones(t)
        arm = rotate_vector(mul(b["Hips"], mul(b["Shoulder_L"], b["UpperArm_L"])), (0, -1, 0))
        return [round(math.degrees(math.asin(rotate_vector(b[f"Shoulder_{s}"], (o, 0, 0))[1])), 1) for s, o in (("L", 1), ("R", -1))], arm
    (l, r), arm = lifts(pose(1), 20.0)
    assert (l, r) == (0, 0) and close(arm, (0, -1, 0), 1e-3)
    (l, r), arm = lifts(pose(0), 21.0)                              # a shrug: up, the arms still hang
    assert (l, r) == (20, 20) and close(arm, (0, -1, 0), 1e-3)
    turn = from_axis_angle((0, 1, 0), 80)
    assert lifts({**pose(0.5), 8: mul(turn, z(17.5))}, 23.0)[0] == [10, 10]           # heading drift changes nothing
    lean = z(10)
    assert lifts({i: mul(lean, pose(1).get(i, I)) for i in range(1, 14)}, 25.0)[0] == [0, 0]   # nor a sideways lean


def test_the_shoulders_turn_with_quick_moves_and_not_with_drift(hub):
    from backend.raw2bvh.quaternion import rotate_vector
    live, y = hub.live, lambda deg: from_axis_angle((0, 1, 0), deg)                   # noqa: E731
    down = {**ARMS_DOWN, 8: from_axis_angle((0, 0, 1), 40), 9: from_axis_angle((0, 0, 1), -40)}   # gain 20 / 40
    hold(live, {}, "tpose", 0.0)
    hold(live, down, "armsdown", 10.0)
    now = 20.0

    def run_for(seconds, left, body=lambda t: 0):
        """left(t): heading added to pod 8, body(t): to every pod -> how far forward the left shoulder points, deg."""
        nonlocal now
        for k in range(int(seconds * 20)):
            t, now = k / 20, now + 0.05
            feed(live, raws({i: mul(y(body(t) + (left(t) if i == 8 else 0)), down.get(i, I)) for i in range(1, 14)}), now)
            b = live.bones(now)
        x, _, z = rotate_vector(b["Shoulder_L"], (1, 0, 0))
        assert close(rotate_vector(mul(b["Shoulder_L"], b["UpperArm_L"]), (0, -1, 0)), (0, -1, 0), 1e-3)   # the arm stays
        return math.degrees(math.atan2(z, x))
    assert abs(run_for(60, lambda t: 0.4 * t)) < 2.5                        # 24 deg of drift in a minute
    before = run_for(1, lambda t: 24)
    assert abs(run_for(0.5, lambda t: 24 - 30) - before - 15) < 1.5         # 30 deg forward at once: 15 drawn, forward
    assert abs(run_for(40, lambda t: 24 - 30)) < 0.5                        # held: back to neutral
    assert abs(run_for(3, lambda t: 24 - 30, body=lambda t: 60 * t)) < 0.5  # the whole body turning is no shoulder turn
    now += 5
    assert abs(run_for(0.05, lambda t: 100)) < 0.01                         # back after a restart, another heading: no jump


def test_leo_firmware_keeps_leo_engine(hub):
    hub.set_device("HW_V0.1", "SW_V1.0_202608", "Suit", 90)
    assert hub.on_angles({1: [0.0, 0.0, 0.0]})["source"] == "leo"
