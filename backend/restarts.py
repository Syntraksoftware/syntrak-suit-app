"""Which pods restarted since the suit was connected, from what the watch sends live.

A pod that restarts (its power went, or it reset) says nothing for more than 1 s: its firmware throws away the first second
of its sensor. The watch repeats a silent pod's last value for 1 s, so the silence is timed from the last value that changed.
After a silence, any of these says restart:
  - status bit 5 (still for 12 s since power on) was set and is not: only a restart clears it for good;
  - status bit 2 (still for 1 s since the pose was reset) was set and is not: the watch's own reset clears it too, but
    without a silence;
  - the pod now faces its start heading and did not before: its filter begins there. A pod that was not settled has only this.
The last two count only if the link stayed up, or a Bluetooth gap could look the same.
A silence with none of them, as long as a restart takes, is counted apart as likely, but only when the watch's own counts
(POD_RATE) say it did not hear the pod either: while a file is copied over Bluetooth the watch drops the live values of the last
pods, which looks just the same from here. In the recordings of 28 December 2026, where the pod's own clock tells, all 26
silences on the cable over 0.1 s were restarts, 1.26 to 3.51 s long. A watch that sends no counts: said in the log, not counted.
"""
from math import atan2, degrees

from backend.raw2bvh.quaternion import inv, mul, rotate_vector
from backend.raw2bvh.skeleton import default_qexp

SETTLED, REF_VALID = 0x20, 0x04
SILENT_S = 1.0          # the shortest restart: the second the pod throws away (seen: 1.3 to 3.6 s)
LIKELY_S = 1.2, 4.0     # a silence this long is likely a restart (seen: 1.26 to 3.51 s by the pods' clocks)
MISSED_S = 1.0          # the watch must have missed the pod for this long, by its counts against the pod it heard most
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
        self.count, self.likely, self._last = {}, {}, {}    # {pod: restarts}, {pod: likely ones}, {pod: (its value, when it last changed)}
        self._counts, self._open = [], []   # the watch's counts [(when, ms, {pod: n})], silences they must still explain [(pod, from, to)]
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
        if link_up and self._counts:
            self._open.append((sid, t0, now))
            return None
        return f"S{sid} was silent for {now - t0:.1f} s: a restart or a loose cable, can't tell which" if link_up else None

    def on_counts(self, ms, counts, now) -> list[tuple[int, str]]:
        """The watch's counts since power on, {pod: n} -> (pod, log line) of the silences the watch saw too."""
        if self._counts and not 0 < ms - self._counts[-1][1] < 300_000:     # the watch itself restarted, or a u16 may have wrapped twice
            self._counts, self._open = [], []
        out, told = [], {}
        for sid, t0, t1 in self._open:
            _, ms0, was = next((c for c in reversed(self._counts) if c[0] <= t0), self._counts[0])
            got = {p: (n - was[p]) & 0xFFFF for p, n in counts.items()}
            missed = (1 - got[sid] / max(max(got.values()), 1)) * (ms - ms0) / 1000 - told.get(sid, 0)
            if missed < MISSED_S:
                continue                                                    # the watch heard it: Bluetooth lost it
            told[sid] = told.get(sid, 0) + t1 - t0
            if LIKELY_S[0] <= t1 - t0 <= LIKELY_S[1]:
                n = self.likely[sid] = self.likely.get(sid, 0) + 1
                out.append((sid, f"S{sid} likely restarted: the watch did not hear it either, for about {t1 - t0:.1f} s ({n} likely since the suit connected)"))
            else:
                out.append((sid, f"S{sid} was silent for {t1 - t0:.1f} s, for the watch too: a restart or a loose cable, can't tell which"))
        self._open, self._counts = [], [*self._counts[-9:], (now, ms, counts)]
        return out
