"""Read frames from a hub serial log (requirements 3.2; plain or .gz, UTF-8) and validate raw quaternions."""
import gzip
import re

from .quaternion import align_sign, norm, normalize

_HEAD = re.compile(r"\[F(\d+)\]\s+ts=(\d+)")
_POD = re.compile(r"^\s*S(\d+)\s+(.*)$")
_FIELD = re.compile(r"(\w+)=\(([^)]*)\)")


def check_raw(q):
    """Validate one raw quaternion. Returns (unit quaternion or None, reason or None).

    Rejected: all zero (pod offline) or norm outside [0.9, 1.1] before normalising.
    """
    n = norm(q)
    if n == 0.0:
        return None, "offline (all zero)"
    if not 0.9 <= n <= 1.1:
        return None, "norm %.3f outside [0.9, 1.1]" % n
    return normalize(q), None


def parse_log(lines):
    """Parse log lines -> list of frames {frame, ts_ms, raw {imu: tuple}, log {imu: {field: tuple}}}.

    `raw` holds the 4-tuples as printed (not validated); `log` all printed columns per pod.
    """
    frames, cur = [], None
    for line in lines:
        h = _HEAD.search(line)
        if h and "[PIPE]" in line:
            cur = {"frame": int(h.group(1)), "ts_ms": int(h.group(2)), "raw": {}, "log": {}}
            frames.append(cur)
            continue
        m = _POD.match(line)
        if m and cur is not None:
            f = {k: tuple(float(x) for x in v.split(",")) for k, v in _FIELD.findall(m.group(2))}
            if "raw" in f:
                cur["raw"][int(m.group(1))] = f["raw"]
                cur["log"][int(m.group(1))] = f
    return frames


def read_log(path):
    """Read a log file (.gz or plain UTF-8) -> list of parsed frames (see parse_log)."""
    opener = gzip.open if str(path).endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8", errors="replace") as fh:
        return parse_log(fh)


def clean_frame(frame, prev=None):
    """Validate and sign-align one parsed frame.

    prev: previous cleaned `raw` dict (or None). Returns {frame, ts_ms, raw {imu: unit q},
    rejected {imu: reason}, log}. Each accepted raw is flipped to a non-negative dot with the
    same pod's previous accepted raw (the rotation is unchanged).
    """
    raw, bad = {}, {}
    for imu, q in frame["raw"].items():
        u, why = check_raw(q)
        if u is None:
            bad[imu] = why
        else:
            raw[imu] = align_sign(u, prev[imu]) if prev and imu in prev else u
    return {"frame": frame["frame"], "ts_ms": frame["ts_ms"], "raw": raw, "rejected": bad,
            "log": frame["log"]}


def load_frames(path, numbers=None):
    """Cleaned frames of a log, sign-continuous over the file; optionally only those in `numbers`.

    Continuity is tracked per pod over ALL frames of the file, then filtered.
    """
    out, prev = [], None
    for f in read_log(path):
        c = clean_frame(f, prev)
        prev = {**(prev or {}), **c["raw"]}
        if numbers is None or c["frame"] in numbers:
            out.append(c)
    return out


def load_raw_frame(path, number):
    """Cleaned frame number `number` of the log (see clean_frame); KeyError if absent."""
    for f in load_frames(path, {number}):
        return f
    raise KeyError(number)


def load_tpose_frame(path, number=1868):
    """The T-pose reference frame (default F1868) of the log: same as load_raw_frame."""
    return load_raw_frame(path, number)
