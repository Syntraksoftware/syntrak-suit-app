"""A pod that restarted is counted once; a gap in the link never is (backend/restarts.py)."""
import struct
import time
from unittest.mock import MagicMock

from backend.raw2bvh.quaternion import from_axis_angle, mul
from backend.restarts import MOUNT, heading

SETTLED, REF, NEW = 0x25, 0x05, 0x01      # status: still for 12 s since power on · its pose is set · just started


def facing(sid, deg):
    """The pod on a person who stands upright and faces deg; 0 is where a pod's filter starts."""
    return mul(mul(from_axis_angle((0, 0, 1), deg - 90), from_axis_angle((1, 0, 0), 90)), MOUNT[sid])


class Suit:
    """What the watch sends, 20 times a second: a silent pod's last value again for 1 s, then nothing from it."""
    def __init__(self, hub):
        self.hub, self.t, self.lines, self.turn = hub, 100.0, [], 0.0
        hub.set_connected("AA")

    def send(self, seconds, silent=(), link=True, **pods):
        """pods: p2=(heading, status). They sway a little, so every value is new."""
        end, since = self.t + seconds, self.t
        while self.t < end:
            self.t += 0.05
            self.turn = 0.01 - self.turn
            for name, (deg, status) in pods.items():
                sid = int(name[1:])
                if sid in silent and self.t - since >= 1:
                    continue
                turn = 0.0 if sid in silent else self.turn
                if link:
                    self.lines += self.hub.on_imu({sid: {"quat": facing(sid, deg + turn), "status": status}}, now=self.t)

    def restarts(self, sid):
        return self.hub.sensors(self.t)["sensors"][str(sid)]["restarts"]


def test_the_start_heading():
    assert all(abs(heading(i, facing(i, 0))) < 1e-6 and abs(heading(i, facing(i, 30)) - 30) < 1e-6 for i in MOUNT)


def test_a_restart_is_counted_once_with_its_time_and_one_log_line(hub):
    s = Suit(hub)
    s.send(2, p2=(40, SETTLED), p5=(40, SETTLED))
    s.send(1.5, silent=[2], p2=(40, SETTLED), p5=(40, SETTLED))
    s.send(20, p2=(0, NEW), p5=(40, SETTLED))
    s.send(20, p2=(0, REF), p5=(40, SETTLED))
    assert (s.restarts(2), s.restarts(5)) == (1, 0)
    assert abs(hub.sensors(s.t)["sensors"]["2"]["restarted_at"] - time.time()) < 5
    assert [(m["source"], m["line"][:12]) for m in s.lines] == [("suit", "S2 restarted")]
    s.send(1.5, silent=[2], p2=(0, REF), p5=(40, SETTLED))      # again, before it was still for 12 s: bit 2 says so
    s.send(1, p2=(0, NEW), p5=(40, SETTLED))
    assert s.restarts(2) == 2 and "(2 since the suit connected)" in s.lines[-1]["line"]


def test_a_gap_in_the_link_is_not_a_restart(hub):
    s = Suit(hub)
    s.send(2, p2=(40, SETTLED), p5=(40, REF))
    s.send(3, link=False, p2=(40, SETTLED), p5=(40, REF))
    s.send(2, p2=(0, SETTLED), p5=(0, NEW))         # both turned, and the watch reset their pose meanwhile
    assert (s.restarts(2), s.restarts(5), s.lines) == (0, 0, [])
    s.send(3, link=False, p2=(0, SETTLED), p5=(0, NEW))
    s.send(2, p2=(0, NEW), p5=(0, NEW))             # settled before the gap and not after it: that is one
    assert (s.restarts(2), s.restarts(5)) == (1, 0)


def test_the_watch_resetting_the_pose_is_not_a_restart(hub):
    s = Suit(hub)
    s.send(2, p2=(40, SETTLED))
    s.send(0.05, p2=(0, NEW))                       # the pod's answer to the reset leaves bit 5 out, once
    s.send(2, p2=(0, 0x21))
    assert s.restarts(2) == 0 and s.lines == []


def test_a_pod_that_was_never_settled(hub):
    s = Suit(hub)
    s.send(2, p2=(40, NEW), p5=(40, SETTLED))
    s.send(1.5, silent=[2], p2=(40, NEW), p5=(40, SETTLED))
    s.send(1, p2=(0, NEW), p5=(40, SETTLED))        # no bit fell, but it faces its start heading
    assert s.restarts(2) == 1
    s.send(1.5, silent=[2], p2=(0, NEW), p5=(40, SETTLED))
    s.send(1, p2=(0, NEW), p5=(40, SETTLED))        # it faced there already: said, not counted
    assert s.restarts(2) == 1 and "can't tell" in s.lines[-1]["line"]


def test_a_silence_is_likely_a_restart_only_if_the_watch_missed_the_pod_too(hub):
    s, n = Suit(hub), {2: 0, 5: 0}
    likely = lambda: hub.sensors(s.t)["sensors"]["2"]["likely"]     # noqa: E731
    still = dict(p2=(0, NEW), p5=(40, SETTLED))     # pod 2 faces its start heading all along: nothing proves a restart

    def second(seconds, silent=(), missed=0.0):     # the watch heard pod 5 at 60 Hz, and pod 2 but for missed seconds
        s.send(seconds, silent=silent, **still)
        n[5] += round(60 * seconds)
        n[2] += round(60 * (seconds - missed))
        got = hub.silences(struct.pack("<I26H", int(s.t * 1000), *[n.get(i, 0) for i in range(1, 14)], *[0] * 13), now=s.t)
        return [m["line"] for m in got]
    assert second(1) == second(1) == []
    second(1.5, silent=[2])                         # the watch heard it all the time: Bluetooth lost it
    assert second(1) == [] and likely() == 0
    second(1.5, silent=[2], missed=1.4)
    assert "S2 likely restarted" in second(1)[0] and (s.restarts(2), likely()) == (0, 1)
    assert hub.sensors(s.t)["sensors"]["2"]["restarted_at"]
    second(6, silent=[2], missed=6)                 # longer than any restart seen: said, not counted
    assert "can't tell" in second(1)[0] and likely() == 1
    assert s.lines == []


def test_a_new_connection_starts_at_zero(hub):
    s = Suit(hub)
    s.send(2, p2=(40, SETTLED))
    s.send(1.5, silent=[2], p2=(40, SETTLED))
    s.send(1, p2=(0, NEW))
    assert s.restarts(2) == 1
    hub.set_connected(None)
    hub.set_connected("AA")
    s.send(1, p2=(40, NEW))
    assert s.restarts(2) == 0 and hub.sensors(s.t)["sensors"]["2"]["restarted_at"] is None


def test_the_log_line_goes_out_to_the_app(hub, qapp):
    from backend.__main__ import wire
    from backend.ble.manager import BleManager
    ble, server = BleManager(), MagicMock()
    wire(ble, hub, server, MagicMock())
    hub.on_imu({2: {"quat": facing(2, 40), "status": SETTLED}}, now=time.monotonic() - 1.5)
    ble.sig_imu_data.emit({2: {"quat": facing(2, 0), "status": NEW}})
    assert [c.args[0]["line"][:12] for c in server.broadcast.call_args_list] == ["S2 restarted"]
