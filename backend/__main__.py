"""python -m backend [--port 8765]: the headless suit backend for the app.

Runs under an offscreen QApplication (BleManager is Qt-signal based and Leo's pose engine is a Qt3D
widget) on a qasync loop, and serves the Hub's messages on ws://127.0.0.1:<port>.
"""
import argparse
import asyncio
import errno
import os
import sys
import threading
import time

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from PyQt6.QtCore import QSettings, QStandardPaths, QTimer  # noqa: E402
from PyQt6.QtWidgets import QApplication  # noqa: E402
import qasync  # noqa: E402

from backend.ble.manager import BleManager  # noqa: E402
from backend.files.service import DEFAULT_DIR, Files  # noqa: E402
from backend.files.solver import Solver  # noqa: E402
from backend.files.usb import find_port  # noqa: E402
from backend.hub import Hub  # noqa: E402
from backend.logbook import Logbook  # noqa: E402
from backend.pose.engine import PoseEngine  # noqa: E402
from backend.server import Server  # noqa: E402

SENSORS_MS = 200        # sensors snapshot at 5 Hz
LIVE_MS = 50            # our live pose at 20 Hz
USB_MS = 2000           # look for a USB cable


def guard(fn, what, report):
    """A Qt slot that never raises: PyQt6 aborts the process on an exception in a slot, so one bad
    packet through Leo's algorithm would take every client down. Report it as a log line instead."""
    def slot(*args):
        try:
            fn(*args)
        except Exception as e:  # noqa: BLE001  any failure must stay inside the slot
            report(f"{what} failed: {type(e).__name__}: {e}")
    return slot


def wire(ble, hub, server, files):
    """Suit events -> hub -> broadcast. State changes push a fresh state message. Every slot is guarded."""
    def report(line):
        try:
            server.broadcast(hub.log(line))
        except Exception:  # noqa: BLE001  never let reporting itself raise into Qt
            print(line, flush=True)

    def g(fn, what):
        return guard(fn, what, report)

    def then_push(update, what="state"):
        def slot(*args):
            update(*args)
            server.broadcast(hub.state())
        return g(slot, what)

    ble.sig_scan_start.connect(then_push(lambda: hub.set_scanning(True)))
    ble.sig_scan_finished.connect(then_push(lambda: hub.set_scanning(False)))
    ble.sig_device_found.connect(then_push(hub.add_device))
    ble.sig_connected.connect(then_push(lambda addr: (hub.set_connected(addr), server.on_connected())))
    ble.sig_disconnected.connect(then_push(lambda: (hub.set_connected(None), server.on_dropped())))
    ble.sig_device_info.connect(then_push(hub.set_device))
    ble.sig_recording_state.connect(then_push(hub.set_recording))
    ble.sig_angle_data.connect(g(lambda d: server.broadcast(hub.on_angles(d)), "pose"))

    def on_imu(d):
        for m in hub.on_imu(d):
            server.broadcast(m)
    ble.sig_imu_data.connect(g(on_imu, "sensors"))
    ble.sig_log.connect(g(report, "log"))
    ble.sig_file_resp.connect(g(lambda p: server.broadcast(files.on_list(p)), "file list"))
    ble.sig_file_remark.connect(g(lambda p: server.broadcast(files.on_remark(p)), "remark"))
    ble.sig_file_chunk.connect(g(files.on_chunk, "download"))
    ble.sig_batch_end.connect(g(files.on_batch_end, "download"))

    def on_result(p):
        if p[1] and files.on_refused(p[0], p[1]):
            return
        for m in hub.on_cmd_result(p):
            server.broadcast(m)
    ble.sig_cmd_result.connect(g(on_result, "command result"))
    ble.sig_cal_status.connect(g(lambda p: server.broadcast(hub.on_cal_status(p)), "calibration"))
    def on_pod_rate(p):
        for m in filter(None, [hub.on_pod_rate(p), *hub.silences(p)]):
            server.broadcast(m)
    ble.sig_pod_rate.connect(g(on_pod_rate, "pod rate"))
    files.on_change = g(lambda: server.broadcast(files.downloads()), "downloads")
    files.on_listed = g(server.broadcast, "file list")
    files.on_problem = g(report, "files")
    return g


def exit_with_parent():
    """The packaged app holds our stdin open: when it closes, or dies, the read ends and so do we."""
    def wait():
        while os.read(0, 1024):
            pass
        os._exit(0)
    threading.Thread(target=wait, daemon=True).start()


def main():
    for out in (sys.stdout, sys.stderr):      # Windows' own code page cannot print our Chinese log lines
        out.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(prog="python -m backend")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--exit-with-parent", action="store_true", help="stop when stdin closes (the packaged app)")
    args = ap.parse_args()
    if args.exit_with_parent:
        exit_with_parent()

    app = QApplication(sys.argv)
    loop = qasync.QEventLoop(app)
    asyncio.set_event_loop(loop)
    ble = BleManager()
    hub = Hub(PoseEngine())
    kept = QSettings("Syntrak", "Syntrak Suit")
    files = Files(send=lambda pkt: asyncio.ensure_future(ble.send_command(pkt, "FileOp")),
                  download_dir=kept.value("download_dir", DEFAULT_DIR), find_port=find_port)
    solver = Solver(files, kept.value("solver_dir", ""))
    solver.on_folder = lambda path: kept.setValue("solver_dir", path)
    files.on_dir = lambda path: (kept.setValue("download_dir", path), solver.on_change())
    files.hub_os, files.recording = lambda: hub.hub_os, lambda: hub.state()["recording"]
    data = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.GenericDataLocation)
    server = Server(hub, ble, files, Logbook(os.path.join(data, "Syntrak Suit", "logs")), solver)
    g = wire(ble, hub, server, files)
    solver.on_change = g(lambda: server.broadcast(solver.message()), "solver")
    solver.on_problem = lambda text: server.broadcast(hub.log(text))
    files.on_saved = g(solver.saved, "solver")
    timer = QTimer()
    def tick():
        if ble.is_connected():
            now = time.monotonic()
            server.broadcast(hub.sensors(now))
            if gone := hub.cal_gone(now):
                server.broadcast(gone)
    timer.timeout.connect(g(tick, "sensors"))
    timer.start(SENSORS_MS)
    live = QTimer()
    live.timeout.connect(g(lambda: ble.is_connected() and server.broadcast(hub.live.frame(time.monotonic())), "live pose"))
    live.start(LIVE_MS)

    cable = QTimer()
    cable.timeout.connect(g(files.check_usb, "USB"))
    cable.start(USB_MS)

    with loop:
        try:
            loop.run_until_complete(server.start(port=args.port))
        except OSError as e:
            if e.errno == errno.EADDRINUSE:
                print(f"Port {args.port} is in use; is another backend running?", file=sys.stderr)
                sys.exit(1)
            raise
        print(f"backend listening on ws://127.0.0.1:{server.port}", flush=True)
        loop.run_forever()


if __name__ == "__main__":
    main()
