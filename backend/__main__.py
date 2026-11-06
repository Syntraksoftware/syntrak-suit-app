"""python -m backend [--port 8765]: the headless suit backend for the app.

Runs under an offscreen QApplication (BleManager is Qt-signal based and Leo's pose engine is a Qt3D
widget) on a qasync loop, and serves the Hub's messages on ws://127.0.0.1:<port>.
"""
import argparse
import asyncio
import errno
import os
import sys
import time

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from PyQt6.QtCore import QTimer  # noqa: E402
from PyQt6.QtWidgets import QApplication  # noqa: E402
import qasync  # noqa: E402

from backend.ble.manager import BleManager  # noqa: E402
from backend.files.service import Files  # noqa: E402
from backend.hub import Hub  # noqa: E402
from backend.pose.engine import PoseEngine  # noqa: E402
from backend.server import Server  # noqa: E402

SENSORS_MS = 200        # sensors snapshot at 5 Hz


def wire(ble, hub, server, files):
    """Suit events -> hub -> broadcast. State changes push a fresh state message."""
    def then_push(update):
        def slot(*args):
            update(*args)
            server.broadcast(hub.state())
        return slot

    ble.sig_scan_start.connect(then_push(lambda: hub.set_scanning(True)))
    ble.sig_scan_finished.connect(then_push(lambda: hub.set_scanning(False)))
    ble.sig_device_found.connect(then_push(hub.add_device))
    ble.sig_connected.connect(then_push(hub.set_connected))
    ble.sig_disconnected.connect(then_push(lambda: hub.set_connected(None)))
    ble.sig_device_info.connect(then_push(hub.set_device))
    ble.sig_recording_state.connect(then_push(hub.set_recording))
    ble.sig_angle_data.connect(lambda d: server.broadcast(hub.on_angles(d)))
    ble.sig_imu_data.connect(hub.on_imu)
    ble.sig_log.connect(lambda line: server.broadcast(hub.log(line)))
    ble.sig_file_resp.connect(lambda p: server.broadcast(files.on_list(p)))
    ble.sig_file_remark.connect(lambda p: server.broadcast(files.on_remark(p)))
    ble.sig_file_chunk.connect(files.on_chunk)
    ble.sig_batch_end.connect(files.on_batch_end)
    files.on_change = lambda: server.broadcast(files.downloads())


def main():
    ap = argparse.ArgumentParser(prog="python -m backend")
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()

    app = QApplication(sys.argv)
    loop = qasync.QEventLoop(app)
    asyncio.set_event_loop(loop)
    ble = BleManager()
    hub = Hub(PoseEngine())
    files = Files(send=lambda pkt: asyncio.ensure_future(ble.send_command(pkt, "FileOp")))
    server = Server(hub, ble, files)
    wire(ble, hub, server, files)
    timer = QTimer()
    timer.timeout.connect(lambda: ble.is_connected() and server.broadcast(hub.sensors(time.monotonic())))
    timer.start(SENSORS_MS)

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
