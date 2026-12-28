"""Solve saved recordings with our own solver, one at a time.

The solver is private and this repo is public, so nothing of it is here: it runs from the syntrak-motion checkout on this
Mac (its folder is a setting), as processes of its own, so a solve never holds up Bluetooth or a recording.
A recording's files are only read. The solver copies them into a Take, <download folder>-takes/<day>_<time>/, and writes
results/<solution>/motion.bvh and report.json there. What the app shows is read from those files, so it outlives a restart;
a solve cut short leaves the recording as not solved (or its last result), to be solved again.
A pod's gyro offset can come from another recording of the same day, so the day's others are made into Takes too.
"""
import asyncio
import glob
import json
import os
import shutil
import subprocess

from backend.files.service import show_file, stem_of

LONGEST_S = 3600        # a solver that hangs must not hold up the ones waiting
UV_DIRS = ("~/.local/bin", "/opt/homebrew/bin", "/usr/local/bin")      # an app opened from Finder has a bare PATH


def runner() -> list[str] | None:
    """The command that runs the solver's Python, None without uv."""
    uv = shutil.which("uv", path=os.pathsep.join([os.environ.get("PATH", ""), *map(os.path.expanduser, UV_DIRS)]))
    return uv and [uv, "run", "--with", "numpy", "--with", "vqf", "python"]


def has_solver(folder: str) -> bool:
    return os.path.isfile(os.path.join(folder, "research", "solve_take.py"))


def read(path: str) -> dict:
    """A .json of the solver's, {} when it is not there or cut short."""
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


class Solver:
    """rec: "<day>/<stem>", as in the download folder."""

    def __init__(self, files, folder: str = ""):
        self.files, self.folder = files, folder         # folder: the syntrak-motion checkout
        self.on_change = lambda: None
        self.on_problem = lambda text: None
        self.on_folder = lambda path: None              # the setting was changed
        self._queue = []                                # the first is being solved
        self._failed = {}                               # rec: why, since the app opened
        self._work = None

    @property
    def takes(self) -> str:
        """Beside the download folder, not in it: that one is laid out like the card, and the solver searches all of it."""
        return os.path.normpath(self.files.download_dir) + "-takes"

    def problem(self) -> str | None:
        if not self.folder:
            return "The solver is not set up. Say in Settings where the syntrak-motion folder is"
        if not has_solver(self.folder):
            return f"No solver found in {self.folder}. Check the folder in Settings"
        return None if runner() else "The solver needs uv, and uv is not installed on this computer"

    def set_folder(self, path: str):
        path = os.path.abspath(os.path.expanduser(path.strip()))
        if not has_solver(path):
            raise FileNotFoundError(f"no solver in {path}, it has no research/solve_take.py")
        self.folder = path
        self.on_folder(path)
        self.on_change()

    # ---- solving
    def saved(self, path: str):
        """A save completed. Not set up: the page says so, and the recording waits for its button."""
        if os.path.basename(os.path.dirname(path)) != "CAL" and not self.problem():
            self.solve(path)

    def solve(self, path: str):
        """path: on the card, or a rec."""
        if why := self.problem():
            raise OSError(why)
        rec = "/".join(path.split("/")[-2:])
        if not os.path.exists(self._raw(rec)):
            raise OSError(f"{rec} has no .raw file on this computer")
        if rec in self._queue:
            return
        self._queue.append(rec)
        if self._work is None or self._work.done():
            self._work = asyncio.ensure_future(self._solve_all())
        self.on_change()

    async def _solve_all(self):
        while self._queue:
            rec = self._queue[0]
            try:
                await asyncio.to_thread(self._solve, rec)
                self._failed.pop(rec, None)
            except Exception as e:  # noqa: BLE001  the row must end as failed, whatever went wrong
                self._failed[rec] = str(e)
                self.on_problem(f"Solving {rec} failed: {e}")
            self._queue.pop(0)
            self.on_change()

    def _solve(self, rec: str):
        raw, take, takes = self._raw(rec), self._take(rec), self.takes
        self._run("research.take", raw, "--out", takes)
        others = [r for r in glob.glob(os.path.join(glob.escape(os.path.dirname(raw)), "*.raw"))
                  if r != raw and os.path.exists(stem_of(r) + ".imu")
                  and not glob.glob(os.path.join(glob.escape(self._take(self._rec(r))), "suit", "*.imu"))]
        if others:
            try:
                self._run("research.take", *others, "--out", takes)
            except RuntimeError:
                pass                                    # one of the others is at fault: its own solve says so
        self._run("research.solve_take", take)
        if self._result(rec)["status"] == "unsolved":
            raise RuntimeError("the solver ended without a solved file")

    def _run(self, module: str, *args: str):
        try:
            p = subprocess.run([*runner(), "-m", module, *args], cwd=self.folder, stdin=subprocess.DEVNULL, capture_output=True,
                               text=True, encoding="utf-8", errors="replace", timeout=LONGEST_S,
                               env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8"})
        except subprocess.TimeoutExpired:
            raise RuntimeError(f"the solver was stopped after {LONGEST_S // 60} minutes") from None
        if p.returncode:
            said = p.stderr.strip()
            e = RuntimeError(said.splitlines()[-1] if said else f"the solver stopped with code {p.returncode}")
            e.add_note(said[-3000:])                    # all of it goes to the Log's opened row
            raise e

    # ---- what is on the disk
    def _raw(self, rec: str) -> str:
        day, stem = rec.split("/")
        return os.path.join(self.files.download_dir, day, stem + ".raw")

    def _rec(self, raw: str) -> str:
        return f"{os.path.basename(os.path.dirname(raw))}/{stem_of(os.path.basename(raw))}"

    def _take(self, rec: str) -> str:
        """As research/take.py names it."""
        day, stem = rec.split("/")
        return os.path.join(self.takes, stem if len(stem) == 15 else f"{day}_{stem}")

    def _bvh(self, rec: str) -> str | None:
        """The newest solved file."""
        found = [b for b in glob.glob(os.path.join(glob.escape(self._take(rec)), "results", "*", "motion.bvh"))
                 if read(os.path.join(os.path.dirname(b), "report.json"))]
        return max(found, key=os.path.getmtime, default=None)

    def _result(self, rec: str) -> dict:
        light, bvh = read(os.path.join(self._take(rec), "take.json")).get("light", {}), self._bvh(rec)
        if light.get("colour") == "red":                # the solver leaves these alone
            return {"status": "failed", "light": "red", "why": light["why"], "error": "the recording can't be used"}
        if not bvh:
            return {"status": "unsolved"}
        r = read(os.path.join(os.path.dirname(bvh), "report.json"))
        return {"status": "solved", "solution": r["solution"], "light": r["light"]["colour"], "why": r["light"]["why"], "file": True}

    def _row(self, rec: str) -> dict:
        row = {"rec": rec, "light": None, "why": [], "solution": None, "error": None, "file": False}
        if rec in self._queue:
            return {**row, "status": "queued" if self._queue.index(rec) else "solving"}
        row.update(self._result(rec))
        if rec in self._failed:                         # an older result, if any, can still be shown
            row.update(status="failed", light=None, why=[], error=self._failed[rec])
        return row

    def reveal(self, rec: str):
        bvh = self._bvh(rec)
        if not bvh:
            raise FileNotFoundError("there is no solved file yet")
        show_file(bvh)

    def message(self) -> dict:
        """Every recording saved on this computer, newest first."""
        raws = glob.glob(os.path.join(glob.escape(self.files.download_dir), "*", "*.raw"))
        recs = sorted((r for r in map(self._rec, raws) if not r.startswith("CAL/")), reverse=True)
        return {"type": "solves", "folder": self.folder, "takes": self.takes, "problem": self.problem(), "recs": [self._row(r) for r in recs]}
