"""Which pods restarted since the suit was connected, from what the watch sends live.

A pod that restarts (its power went, or it reset) says nothing for more than 1 s: its firmware throws away the first second
of its sensor. The watch repeats a silent pod's last value for 1 s, so the silence is timed from the last value that changed.
After a silence, any of these says restart:
  - status bit 5 (still for 12 s since power on) was set and is not: only a restart clears it for good;
  - status bit 2 (still for 1 s since the pose was reset) was set and is not: the watch's own reset clears it too, but
    without a silence;
  - the pod now faces its start heading and did not before: its filter begins there. A pod that was not settled has only this.
The last two count only if the link stayed up, or a Bluetooth gap could look the same. A silence with none of them may have been
a restart or a loose cable: said in the log, not counted.
"""
from math import atan2, degrees

from backend.raw2bvh.quaternion import inv, mul, rotate_vector
from backend.raw2bvh.skeleton import default_qexp

SETTLED, REF_VALID = 0x20, 0x04
SILENT_S = 1.0          # the shortest restart: the second the pod throws away (seen: 1.3 to 3.6 s)
LINK_GAP_S = 0.5        # nothing at all from the watch (it sends 20 times a second) for this long: a gap in the link
ARM = default_qexp()[8]
MOUNT = {**default_qexp(), 10: ARM, 11: ARM}   # chip -> body as in the pods' firmware (imu_mount.c), not our corrected upper arms
START_DEG, AWAY_DEG = 4.0, 5.0  # this near the start heading after the silence, further than this from it before


def heading(sid, q):
    """Which way the pod faces, deg; 0 is where its filter starts (pod firmware, attitude.c reset_impl)."""
    x, y, _ = rotate_vector(mul(q, inv(MOUNT[sid])), (0.0, 0.0, -1.0))
    return degrees(atan2(y, x))


class Restarts:
    def __init__(self):
        self.count, self._last = {}, {}     # {pod: restarts}, {pod: (its value, when it last changed)}
        self._heard = self._gap = None      # when the watch last sent anything, when the last gap in the link ended

    def heard(self, now):
        if self._heard is not None and now - self._heard > LINK_GAP_S:
            self._gap = now
        self._heard = now

    def on_imu(self, sid, q, status, now) -> str | None:
        """One live sample -> the log line when the pod is back from a silence, else None."""
        self.heard(now)
        value = (tuple(q), status)
        (q0, status0), t0 = self._last.get(sid, (value, now))
        if value == (q0, status0) and sid in self._last:
            return None
        self._last[sid] = value, now
        if now - t0 < SILENT_S:
            return None
        fell, link_up = status0 & ~status, self._gap is None or self._gap <= t0
        if fell & SETTLED or link_up and (fell & REF_VALID or abs(heading(sid, q)) < START_DEG and abs(heading(sid, q0)) > AWAY_DEG):
            n = self.count[sid] = self.count.get(sid, 0) + 1
            return f"S{sid} restarted: silent for {now - t0:.1f} s, then it began again ({n} since the suit connected)"
        return f"S{sid} was silent for {now - t0:.1f} s: a restart or a loose cable, can't tell which" if link_up else None
