"""Our solver, played by two small scripts in a folder laid out like the syntrak-motion checkout."""
import asyncio
import json
import sys

import pytest

from backend.files import solver as solver_module
from backend.files.service import Files
from backend.files.solver import Solver
from backend.tests.test_files import DAY, chunk, listing

TAKE = """
import json, pathlib, shutil, sys
*raws, _, out = sys.argv[1:]
for raw in map(pathlib.Path, raws):
    take = pathlib.Path(out) / f"{raw.parent.name}_{raw.stem}"
    (take / "suit").mkdir(parents=True, exist_ok=True)
    for f in raw.parent.glob(raw.stem + ".*"):
        shutil.copy(f, take / "suit")
    red = raw.read_bytes() == b"EMPTY"
    (take / "take.json").write_text(json.dumps({"light": {"colour": "red" if red else "green", "why": ["no pod data"] if red else []}}))
"""
SOLVE = """
import json, pathlib, sys, time
take = pathlib.Path(sys.argv[1])
log = take.parent / "order.txt"
said = lambda x: log.open("a").write(f"{x} {take.name}\\n")
said("start")
raw = next((take / "suit").glob("*.raw")).read_bytes()
if raw == b"BROKEN":
    print("Installed 2 packages", file=sys.stderr)
    raise ValueError("solver says no")
if raw != b"EMPTY":
    time.sleep(0.1)
    solution = "vqf-still" if list((take / "suit").glob("*.imu")) else "pod"
    out = take / "results" / solution
    out.mkdir(parents=True, exist_ok=True)
    (out / "motion.bvh").write_text("SOLVED")
    (out / "report.json").write_text(json.dumps({"solution": solution, "light": {"colour": "yellow", "why": ["pod 4 restarted"]}}))
said("end")
"""


@pytest.fixture
def solver(tmp_path, monkeypatch):
    monkeypatch.setattr(solver_module, "runner", lambda: [sys.executable])
    research = tmp_path / "motion" / "research"
    research.mkdir(parents=True)
    (research / "take.py").write_text(TAKE)
    (research / "solve_take.py").write_text(SOLVE)
    files = Files(send=lambda p: None, download_dir=str(tmp_path / "saved"))
    s = Solver(files, str(tmp_path / "motion"))
    files.on_saved = s.saved
    s.said = []
    s.on_problem = s.said.append
    return s


def save(tmp_path, rec, raw=b"RAW", imu=True):
    day, stem = rec.split("/")
    (tmp_path / "saved" / day).mkdir(parents=True, exist_ok=True)
    for ext, data in ((".raw", raw), (".bvh", b"WATCH"), *([(".imu", b"IMU")] if imu else [])):
        (tmp_path / "saved" / day / (stem + ext)).write_bytes(data)


def kept(tmp_path):
    return {str(p.relative_to(tmp_path)): p.read_bytes() for p in (tmp_path / "saved").rglob("*") if p.is_file()}


def run(solver, *recs):
    async def main():
        for r in recs:
            solver.solve(r)
        await solver._work
    asyncio.run(main())
    return {r["rec"]: r for r in solver.message()["recs"]}


def test_a_solved_recording_says_its_light_and_leaves_the_watchs_files_alone(solver, tmp_path):
    save(tmp_path, "20261228/143628"), save(tmp_path, "20261228/144549", imu=False), save(tmp_path, "CAL/20261228_100000")
    before = kept(tmp_path)
    assert [r["status"] for r in solver.message()["recs"]] == ["unsolved", "unsolved"]      # a calibration is no recording
    rows = run(solver, "20261228/143628", "20261228/144549")
    assert rows["20261228/143628"] == {"rec": "20261228/143628", "status": "solved", "light": "yellow", "why": ["pod 4 restarted"],
                                       "solution": "vqf-still", "error": None, "file": True}
    assert rows["20261228/144549"]["solution"] == "pod"                                     # no raw data
    assert kept(tmp_path) == before
    assert (tmp_path / "saved-takes" / "20261228_143628" / "results" / "vqf-still" / "motion.bvh").read_text() == "SOLVED"
    again = Solver(solver.files, solver.folder)                                             # the app was closed and opened
    assert {r["rec"]: r for r in again.message()["recs"]} == rows


def test_two_saves_in_a_row_are_solved_one_after_the_other(solver, tmp_path):
    save(tmp_path, "20261228/1"), save(tmp_path, "20261228/2")

    async def main():
        solver.saved(f"{DAY[:-8]}20261228/1"), solver.saved(f"{DAY[:-8]}20261228/2"), solver.saved(f"{DAY[:-8]}20261228/2")
        shown = [r["status"] for r in solver.message()["recs"]]
        beat = 0
        while not solver._work.done():
            await asyncio.sleep(0.01)
            beat += 1
        return shown, beat
    shown, beat = asyncio.run(main())
    assert shown == ["queued", "solving"] and beat > 5                                      # the event loop stayed free
    assert (tmp_path / "saved-takes" / "order.txt").read_text().splitlines() == [
        "start 20261228_1", "end 20261228_1", "start 20261228_2", "end 20261228_2"]


def test_the_days_other_recordings_become_takes_first(solver, tmp_path):
    save(tmp_path, "20261228/1"), save(tmp_path, "20261228/2"), save(tmp_path, "20261227/3")
    rows = run(solver, "20261228/1")
    assert {p.name for p in (tmp_path / "saved-takes").iterdir() if p.is_dir()} == {"20261228_1", "20261228_2"}
    assert rows["20261228/2"]["status"] == "unsolved"


def test_a_failure_says_why_and_the_next_one_still_goes(solver, tmp_path):
    save(tmp_path, "20261228/1", raw=b"BROKEN"), save(tmp_path, "20261228/2", raw=b"EMPTY"), save(tmp_path, "20261228/3")
    before = kept(tmp_path)
    rows = run(solver, "20261228/1", "20261228/2", "20261228/3")
    assert [(r["status"], r["error"]) for r in rows.values()] == [
        ("solved", None), ("failed", "the recording can't be used"), ("failed", "ValueError: solver says no")]
    assert rows["20261228/2"]["why"] == ["no pod data"] and rows["20261228/2"]["light"] == "red"
    assert solver.said == ["Solving 20261228/1 failed: ValueError: solver says no"]
    assert kept(tmp_path) == before
    (tmp_path / "saved" / "20261228" / "1.raw").write_bytes(b"RAW")
    assert run(solver, "20261228/1")["20261228/1"]["status"] == "solved"                    # solve again


def test_not_set_up_says_so_and_a_save_is_no_error(solver, tmp_path, monkeypatch):
    save(tmp_path, "20261228/1")
    good, solver.folder = solver.folder, ""
    assert "not set up" in solver.message()["problem"]
    solver.saved("20261228/1")                                                              # quiet: the page says it
    with pytest.raises(OSError, match="not set up"):
        solver.solve("20261228/1")
    solver.folder = str(tmp_path / "gone")
    assert "No solver found" in solver.message()["problem"]
    with pytest.raises(OSError, match="no solver in"):
        solver.set_folder(str(tmp_path))
    kept_as = []
    solver.on_folder = kept_as.append
    solver.set_folder(good + " ")
    assert kept_as == [good] and solver.message()["problem"] is None
    monkeypatch.setattr(solver_module, "runner", lambda: None)
    assert "uv is not installed" in solver.message()["problem"]


def test_quit_half_way_leaves_it_unsolved_and_it_can_be_solved_again(solver, tmp_path):
    save(tmp_path, "20261228/1")
    half = tmp_path / "saved-takes" / "20261228_1" / "results" / "vqf-still"
    half.mkdir(parents=True)
    (half / "motion.bvh").write_text("SOL")
    assert solver.message()["recs"][0]["status"] == "unsolved"                              # no report yet
    (half / "report.json").write_text('{"solution": "vqf')
    assert solver.message()["recs"][0]["status"] == "unsolved"                              # nor a whole one
    assert run(solver, "20261228/1")["20261228/1"]["status"] == "solved"
    assert (half / "motion.bvh").read_text() == "SOLVED"


def test_a_bluetooth_save_is_solved_once_all_of_it_is_here(qapp, solver, tmp_path):
    solver.files.on_saved = (saved := []).append
    listing(solver.files, DAY, "1.bvh", "1.raw")
    solver.files.save(f"{DAY}/1")
    solver.files.on_chunk(chunk(3, 0, b"BVH"))
    solver.files.on_batch_end(3)
    assert saved == []
    solver.files.on_chunk(chunk(3, 0, b"RAW"))
    assert saved == [f"{DAY}/1"]


def test_the_app_gets_the_list_and_its_commands_reach_the_solver(hub, solver, tmp_path, monkeypatch):
    from backend.server import Server
    from websockets.asyncio.client import connect
    save(tmp_path, "20261228/1")
    monkeypatch.setattr(solver_module, "show_file", (shown := []).append)

    async def main():
        server = Server(hub, None, solver.files, solver=solver)
        solver.on_change = lambda: server.broadcast(solver.message())
        await server.start(port=0)
        try:
            async with connect(f"ws://127.0.0.1:{server.port}") as ws:
                async def until(kind, ok=lambda m: True):
                    while True:
                        m = json.loads(await asyncio.wait_for(ws.recv(), 10))
                        if m["type"] == kind and ok(m):
                            return m
                assert (await until("solves"))["takes"] == str(tmp_path / "saved-takes")
                await ws.send(json.dumps({"cmd": "reveal_solved", "path": "20261228/1"}))
                assert "no solved file yet" in (await until("notice"))["text"]
                await ws.send(json.dumps({"cmd": "solve", "path": "20261228/1"}))
                await until("solves", lambda m: m["recs"][0]["status"] == "solved")
                await ws.send(json.dumps({"cmd": "reveal_solved", "path": "20261228/1"}))
                while not shown:
                    await asyncio.sleep(0.01)
        finally:
            await server.stop()
    asyncio.run(main())
    assert shown == [str(tmp_path / "saved-takes" / "20261228_1" / "results" / "vqf-still" / "motion.bvh")]
