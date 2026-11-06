"""PyQt UI regression check: build MainWindow, fake a connection + data, visit every page, load a BVH, screenshot each.
Runs on the real display (Qt3D crashes on QT_QPA_PLATFORM=offscreen once a window is shown); a window flashes up.
Usage: .venv/bin/python tools/ui_smoke.py OUT_DIR   (set SMOKE_BVH=/path/file.bvh to test Playback)"""
import sys, os, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT); os.chdir(ROOT)
from PyQt6.QtWidgets import QApplication
app = QApplication(sys.argv)
from ui import theme
app.setFont(theme.load_fonts())
from ble_manager import BleManager
from ui.main_window import MainWindow
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
m = BleManager(); w = MainWindow(m); w.resize(1360, 860); w.show()
def pump(n=5):
    for _ in range(n): app.processEvents(); time.sleep(0.02)
def shot(name): pump(); w.grab().save(f"{OUT}/{name}.png"); print("shot", name)

pump(); shot("1_disconnected")
assert not w.rail_btns["sd"].isEnabled() and w.live.p_connect.isVisible()

# fake: scan result, connect, device info, 25 angle packets (the 4 s capture's real values), IMU for 7 sensors
m.sig_device_found.emit("57F7BFCA-3AE8-99FF-CEF1-331CEB71BDC5", "Syntrak Ski Motion Cap Suit Gen1")
m.sig_connected.emit("57F7BFCA-3AE8-99FF-CEF1-331CEB71BDC5")
m.sig_device_info.emit("HW_V0.1", "SW_V1.0_202608", "Syntrak Ski Motion Cap Suit Gen1", 100)
real = {1:[230.1,-58.7,74.8],8:[-420.4,-45.0,505.5],9:[418.3,44.4,-516.7],10:[127.8,-47.0,-92.1],
        11:[305.4,-40.6,-220.0],12:[-382.7,20.6,-383.0],13:[-363.4,-13.3,246.7]}
for s in range(2,8): real[s] = [0.0,0.0,0.0]
w.live._tick -= 1.0
for i in range(25):
    d = {k: [v[0]+i*0.8, v[1], v[2]-i*0.5] for k, v in real.items()}; d["frame_cnt"] = 2459 + int(i*0.71)
    m.sig_angle_data.emit(d)
    for sid in (1,8,9,10,11,12,13):
        m.sig_imu_data.emit({sid: {"online": True, "quat": (0.06,-0.67,0.05,-0.74), "status": 0x11}})
w.live.refresh(); shot("2_live_connected")
lv = w.live
print("tags:", lv.tag_conn.text(), "|", lv.tag_offline.text(), "|", lv.tag_cal.text(), "|", lv.tag_rate.text())
print("online:", lv.big_online.val.text(), "bat:", lv.big_bat.val.text(), "S10 Y:", lv.joint_rows[10][1][0].text(),
      "frames:", lv.kv_link.vals["Suit frames"].text(), "trace pts:", len(lv.curves[0].getData()[0]))
assert lv.tag_offline.text() == "6 sensors offline" and lv.big_online.val.text() == "7/13"
assert w.skeleton_view._last_frame_cnt != 0, "3D view lost frame_cnt"
assert w.live.frame is not None

w.go("sd"); shot("3_sd_card")
w.go("sensors"); assert w._sensor_dialog.refresh_timer.isActive(); shot("4_sensors")
w.go("playback"); assert not w._streaming; shot("5_playback_empty")
if os.environ.get("SMOKE_BVH"):
    assert w.skeleton_view.load_bvh(os.environ["SMOKE_BVH"])
    w._update_bvh_ui(); pump(10); w.live.refresh(); shot("6_playback_loaded")
    print("file:", lv.tag_file.text(), "| frames:", lv.kv_file.vals["Frames"].text(), "| rate:", lv.kv_file.vals["Frame rate"].text())
# a live packet during playback must not reach the 3D view
before = dict(w.skeleton_view._angles); m.sig_angle_data.emit({10: [999.0, 999.0, 999.0], "frame_cnt": 1})
assert w.skeleton_view._angles.get(10) != [999.0, 999.0, 999.0], "live leaked into playback"
w.go("live"); assert w._streaming and not w.skeleton_view.is_bvh_mode() and not w._sensor_dialog.refresh_timer.isActive()
m.sig_disconnected.emit(); pump(); assert w.page == "live" and lv.p_connect.isVisible()
print("UI SMOKE OK")
