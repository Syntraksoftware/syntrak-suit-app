"""SyntrakView main window in the Telos frame: rail · topbar · pages.
Pages: Live/Playback (one page, two modes: ui/live_page.py), SD card (ui/bvh_file_dialog.py), Sensors (ui/sensor_viewer_dialog.py)."""
import asyncio
import os
import time
import configparser
from typing import Optional
from PyQt6.QtWidgets import (QWidget, QVBoxLayout, QHBoxLayout, QPushButton, QListWidget, QListWidgetItem, QLabel,
                             QFrame, QDialog, QDialogButtonBox, QFileDialog, QStackedWidget, QButtonGroup)
from PyQt6.QtCore import Qt
from PyQt6.QtGui import QPixmap, QIcon, QColor

from skeleton_qt3d_view import Qt3DSkeletonWidget, get_available_avatars, DEFAULT_AVATAR
from sensor_data_parser import SensorDataParser
from ui import theme
from ui.widgets import label
from ui.live_page import LivePage
from ui.bvh_file_dialog import BvhFileManagerDialog
from ui.sensor_viewer_dialog import SensorViewerDialog

CONFIG_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'config.ini')


def load_config():
    cfg = configparser.ConfigParser()
    if os.path.exists(CONFIG_PATH):
        cfg.read(CONFIG_PATH, encoding='utf-8')
    return cfg


def save_config(cfg):
    with open(CONFIG_PATH, 'w', encoding='utf-8') as f:
        cfg.write(f)


def get_config_avatar():
    cfg = load_config()
    if cfg.has_option('Appearance', 'avatar'):
        return cfg.get('Appearance', 'avatar')
    return DEFAULT_AVATAR


def set_config_avatar(avatar_name):
    cfg = load_config()
    if not cfg.has_section('Appearance'):
        cfg.add_section('Appearance')
    cfg.set('Appearance', 'avatar', avatar_name)
    save_config(cfg)


def get_config_last_bvh_dir():
    """最近打开BVH文件的目录；默认桌面 bvhdownload，再退回用户目录"""
    cfg = load_config()
    if cfg.has_option('File', 'last_bvh_dir'):
        d = cfg.get('File', 'last_bvh_dir')
        if os.path.isdir(d):
            return d
    default_dir = os.path.join(os.path.expanduser('~'), 'Desktop', 'bvhdownload')
    return default_dir if os.path.isdir(default_dir) else os.path.expanduser('~')


def set_config_last_bvh_dir(dir_path):
    cfg = load_config()
    if not cfg.has_section('File'):
        cfg.add_section('File')
    cfg.set('File', 'last_bvh_dir', dir_path)
    save_config(cfg)


class AvatarSelectDialog(QDialog):
    def __init__(self, current_avatar, parent=None):
        super().__init__(parent)
        self.setWindowTitle("Select Avatar")
        self.setMinimumSize(280, 320)
        layout = QVBoxLayout(self)
        layout.addWidget(QLabel("Available avatars"))
        self.list_widget = QListWidget()
        for name in get_available_avatars():
            item = QListWidgetItem(name)
            self.list_widget.addItem(item)
            if name == current_avatar:
                self.list_widget.setCurrentItem(item)
        self.list_widget.itemDoubleClicked.connect(self.accept)
        layout.addWidget(self.list_widget)
        buttons = QDialogButtonBox(QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel)
        buttons.accepted.connect(self.accept)
        buttons.rejected.connect(self.reject)
        layout.addWidget(buttons)

    def get_selected(self):
        item = self.list_widget.currentItem()
        return item.text() if item else None


# rail: (key, glyph, label, group head before it)
RAIL = [("live", "●", "Live", "SUIT"), ("sensors", "◫", "Sensors", None),
        ("sd", "▤", "SD card", "RECORDINGS"), ("playback", "▶", "Playback", None)]
CRUMB = {"live": ("Suit", "Live"), "sensors": ("Suit", "Sensors"), "sd": ("Recordings", "SD card"),
         "playback": ("Recordings", "Playback")}
NEEDS_SUIT = {"sensors", "sd"}


class MainWindow(QWidget):
    def __init__(self, ble_mgr):
        super().__init__()
        self.ble_mgr = ble_mgr
        self.setWindowTitle("SyntrakView")
        self.setWindowIcon(QIcon("pics/Ski.png"))
        self.resize(1360, 860)
        self.setStyleSheet(theme.QSS)

        self._is_ble_connected = False
        self._is_recording = False
        self._addr = None
        self.found_addr_set = set()
        self.page = "live"
        # one parser for the app's life; IMU data reaches it only while connected
        self._sensor_parser = SensorDataParser()

        # 3D view (core, untouched); the light stage colour is set from here
        self._current_avatar = get_config_avatar()
        self.skeleton_view = Qt3DSkeletonWidget(avatar_name=self._current_avatar)
        self.skeleton_view.view.defaultFrameGraph().setClearColor(QColor(theme.SUNKEN))

        # pages
        self.live = LivePage(self.skeleton_view, lambda: self._sensor_parser if self._is_ble_connected else None)
        self._file_dialog: Optional[BvhFileManagerDialog] = BvhFileManagerDialog(self)
        self._file_dialog.setWindowFlags(Qt.WindowType.Widget)
        self._file_dialog.sig_send_ble_cmd.connect(
            lambda pkt: asyncio.get_running_loop().create_task(self.ble_mgr.send_command(pkt, "FileOp")))
        self._file_dialog.sig_log.connect(self.append_log)
        self._sensor_dialog = SensorViewerDialog(self._sensor_parser, self)
        self._sensor_dialog.setWindowFlags(Qt.WindowType.Widget)
        self._sensor_dialog.refresh_timer.stop()          # runs only while its page is shown
        self.stack = QStackedWidget()
        self.pages = {"live": self.live, "playback": self.live, "sd": self._file_dialog, "sensors": self._sensor_dialog}
        for w in (self.live, self._file_dialog, self._sensor_dialog):
            self.stack.addWidget(w)

        right = QVBoxLayout()
        right.setContentsMargins(0, 0, 0, 0)
        right.setSpacing(0)
        right.addWidget(self._topbar())
        right.addWidget(self.stack, 1)
        root = QHBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)
        root.addWidget(self._rail())
        root.addLayout(right, 1)

        self._wire()
        self._update_rail()
        self.go("live")

    # ---------- frame ----------
    def _rail(self):
        rail = QFrame()
        rail.setObjectName("rail")
        rail.setFixedWidth(184)
        v = QVBoxLayout(rail)
        v.setContentsMargins(8, 14, 8, 10)
        v.setSpacing(1)
        logo = QLabel()  # the brand's own lockup, never the name typed out
        pix = QPixmap(theme.LOGO).scaledToHeight(28, Qt.TransformationMode.SmoothTransformation)
        pix.setDevicePixelRatio(2)                       # crisp on Retina: 28px source shown at 14pt
        logo.setPixmap(pix)
        logo.setContentsMargins(10, 0, 0, 8)
        v.addWidget(logo)
        self.rail_group = QButtonGroup(self)
        self.rail_btns = {}
        for key, glyph, text, head in RAIL:
            if head:
                v.addWidget(label(head, "rh"))
            b = QPushButton(f"{glyph}   {text}")
            b.setCheckable(True)
            b.setCursor(Qt.CursorShape.PointingHandCursor)
            b.clicked.connect(lambda _, k=key: self.go(k))
            self.rail_group.addButton(b)
            self.rail_btns[key] = b
            v.addWidget(b)
        v.addStretch()
        self.btn_avatar = QPushButton("☺   Avatar")
        self.btn_avatar.setToolTip("Choose the 3D avatar")
        self.btn_avatar.clicked.connect(self.on_avatar_click)
        v.addWidget(self.btn_avatar)
        return rail

    def _topbar(self):
        bar = QFrame()
        bar.setObjectName("topbar")
        bar.setFixedHeight(52)
        h = QHBoxLayout(bar)
        h.setContentsMargins(22, 0, 22, 0)
        self.crumb = label("", "crumb")
        self.crumb.setTextFormat(Qt.TextFormat.RichText)
        h.addWidget(self.crumb)
        h.addStretch()
        self.chip = QLabel()
        self.chip.setObjectName("chip")
        self.chip.setTextFormat(Qt.TextFormat.RichText)
        self.chip.setCursor(Qt.CursorShape.PointingHandCursor)
        self.chip.mousePressEvent = lambda e: self.go("live")
        self.chip.setFixedHeight(28)
        h.addWidget(self.chip)
        self._update_chip()
        return bar

    def _update_chip(self):
        on = self._is_ble_connected
        self.chip.setText(f"<span style='color:{theme.OK if on else theme.FAINT}'>●</span>&nbsp; "
                          f"Suit · {'connected' if on else 'not connected'}")
        self.chip.setToolTip(self._addr or "No suit connected")

    def _update_rail(self):
        for key in NEEDS_SUIT:
            self.rail_btns[key].setEnabled(self._is_ble_connected)
            self.rail_btns[key].setToolTip("" if self._is_ble_connected else "Connect a suit first")

    def go(self, key):
        """Switch page. Live and Playback share one page (the 3D view can't move)."""
        if key in NEEDS_SUIT and not self._is_ble_connected:
            key = "live"
        if self.page == "playback" and key != "playback":
            self._leave_playback()
        if self.page == "sensors" and key != "sensors":
            self._sensor_dialog.refresh_timer.stop()
        self.page = key
        self.rail_btns[key].setChecked(True)
        self.stack.setCurrentWidget(self.pages[key])
        a, b = CRUMB[key]
        self.crumb.setText(f"<span style='color:{theme.MUTED}'>{a}</span>"
                           f"<span style='color:{theme.FAINT}'>&nbsp;&nbsp;›&nbsp;&nbsp;</span><b>{b}</b>")
        if key == "playback":
            self._enter_playback()
        elif key == "live":
            self.live.set_mode("live")
        elif key == "sd":
            self._file_dialog.refresh_dir()
        elif key == "sensors":
            self._sensor_dialog.refresh_timer.start(50)

    def _enter_playback(self):
        # live angles stop reaching the 3D view, so they can't mix with the file's (both write _angles)
        self._stream_to_3d(False)
        self.live.set_mode("playback")
        self._update_bvh_ui()

    def _leave_playback(self):
        if self.skeleton_view.is_bvh_mode():
            self.skeleton_view.stop_bvh()
        self._stream_to_3d(True)

    def _stream_to_3d(self, on):
        if on and not self._streaming:
            self.ble_mgr.sig_angle_data.connect(self.skeleton_view.update_angles)
        elif not on and self._streaming:
            self.ble_mgr.sig_angle_data.disconnect(self.skeleton_view.update_angles)
        self._streaming = on

    # ---------- wiring ----------
    def _wire(self):
        lv = self.live
        lv.btn_scan.clicked.connect(self.on_click_scan)
        lv.btn_connect.clicked.connect(self.on_click_connect_toggle)
        lv.btn_disconnect.clicked.connect(self.on_click_connect_toggle)
        lv.list_devices.itemDoubleClicked.connect(self.on_list_item_double_click)
        lv.btn_sync.clicked.connect(self.on_sync_system_time)
        lv.btn_rec.clicked.connect(self.on_toggle_record_click)
        lv.btn_open.clicked.connect(self.on_open_bvh_click)
        lv.btn_bvh_play.clicked.connect(self.on_bvh_play_click)
        lv.btn_bvh_stop.clicked.connect(self.on_bvh_stop_click)
        lv.cmb_bvh_speed.currentIndexChanged.connect(self.on_bvh_speed_changed)
        lv.chk_bvh_loop.stateChanged.connect(self.on_bvh_loop_changed)
        lv.chk_bvh_retarget.stateChanged.connect(self.on_bvh_retarget_changed)
        lv.slider_bvh.sliderMoved.connect(self.on_bvh_slider_moved)
        lv._timer.timeout.connect(self._update_bvh_ui)

        m = self.ble_mgr
        m.sig_device_found.connect(self.update_device_list)
        m.sig_scan_start.connect(self.clear_device_list)
        m.sig_scan_start.connect(self._on_scan_start)
        m.sig_scan_finished.connect(self._on_scan_finished)
        m.sig_connected.connect(self.on_ble_connected)
        m.sig_disconnected.connect(self.on_ble_disconnected)
        m.sig_device_info.connect(self.update_device_detail_info)
        m.sig_recording_state.connect(self.on_recording_state_changed)
        # order matters: the dashboard reads frame_cnt before the 3D view's slot pops it
        m.sig_angle_data.connect(self.live.on_angles)
        self._streaming = False
        self._stream_to_3d(True)
        m.sig_log.connect(self.append_log)
        m.sig_file_resp.connect(self.on_file_response)
        m.sig_file_remark.connect(self.on_file_remark)
        m.sig_file_chunk.connect(self.on_file_chunk)
        m.sig_batch_end.connect(self.on_batch_end)

    # ---------- SD card page: forward replies whether or not the page is showing,
    # so a download keeps going while you look at another page ----------
    def on_file_response(self, payload: bytes):
        self._file_dialog.process_file_response(payload)

    def on_file_remark(self, payload: bytes):
        self._file_dialog.process_remark_response(payload)

    def on_file_chunk(self, payload: bytes):
        self._file_dialog.process_file_chunk(payload)

    def on_batch_end(self, next_offset: int):
        self._file_dialog.process_batch_end(next_offset)

    def open_bvh_file_manager(self):
        self.go("sd")

    # ---------- connection ----------
    def on_ble_connected(self, mac_addr: str):
        self._is_ble_connected = True
        self._addr = mac_addr
        self.skeleton_view.set_connected(True)
        self.ble_mgr.sig_imu_data.connect(self._on_sensor_imu_data)
        self.live.set_connected(True)
        self._is_recording = False
        self._update_rec_ui()
        self._update_chip()
        self._update_rail()

    def on_ble_disconnected(self):
        self._is_ble_connected = False
        self._addr = None
        self.skeleton_view.set_connected(False)
        try:
            # 解除IMU信号订阅，避免多次断开-连接后槽累积
            self.ble_mgr.sig_imu_data.disconnect(self._on_sensor_imu_data)
        except TypeError:
            pass
        self.live.set_connected(False)
        self._file_dialog.clear_file_tree()
        self._update_chip()
        self._update_rail()
        if self.page in NEEDS_SUIT:
            self.go("live")

    def update_device_detail_info(self, hw_ver: str, fw_ver: str, dev_name: str, batLevel: int):
        self.live.set_device(hw_ver, fw_ver, dev_name, batLevel, self._addr)

    def clear_device_list(self):
        self.live.list_devices.clear()
        self.found_addr_set.clear()

    def update_device_list(self, addr: str, name: str):
        if addr in self.found_addr_set:
            return
        self.found_addr_set.add(addr)
        item = QListWidgetItem(f"{name}\n{addr}")
        item.setData(Qt.ItemDataRole.UserRole, addr)
        self.live.list_devices.addItem(item)
        if self.live.list_devices.count() == 1:
            self.live.list_devices.setCurrentItem(item)

    def _on_scan_start(self):
        self.live.btn_scan.setText("Scanning…")
        self.live.btn_scan.setEnabled(False)

    def _on_scan_finished(self):
        self.live.btn_scan.setText("Scan for suits")
        self.live.btn_scan.setEnabled(True)

    def on_click_scan(self):
        self.append_log("Start scanning clicked")
        asyncio.get_running_loop().create_task(self.ble_mgr.start_scan())

    def on_click_connect_toggle(self):
        if self._is_ble_connected:
            self.append_log("Request to disconnect")
            asyncio.get_running_loop().create_task(self.ble_mgr.disconnect())
            return
        item = self.live.list_devices.currentItem()
        if not item:
            self.append_log("Select a suit from the list to connect")
            return
        addr = item.data(Qt.ItemDataRole.UserRole)
        self.append_log(f"Prepare to connect device: {addr}")
        asyncio.get_running_loop().create_task(self.ble_mgr.connect_device(addr))

    def on_list_item_double_click(self, item: QListWidgetItem):
        addr = item.data(Qt.ItemDataRole.UserRole)
        self.append_log(f"Double-clicked a device, connecting to:{addr}")
        asyncio.get_running_loop().create_task(self.ble_mgr.connect_device(addr))

    def append_log(self, msg: str):
        self.live.append_log(msg)

    def on_sync_system_time(self):
        """同步PC UTC时间(日期+时分秒)发送给ESP32-S3，匹配ble_cmd_pkt_t协议"""
        if not self.ble_mgr.is_connected():
            self.append_log("No device connected, cannot sync time!")
            return
        utc_ts = int(time.time())
        tz_offset_sec = -time.timezone      # 本地-UTC
        pkt = bytearray([0x07])
        pkt.extend((8).to_bytes(2, "little"))
        pkt.extend(utc_ts.to_bytes(4, "little"))
        pkt.extend(tz_offset_sec.to_bytes(4, "little", signed=True))
        self.append_log(f"Sync time: UTC_ts={utc_ts}, tz_offset_sec={tz_offset_sec}")
        asyncio.get_running_loop().create_task(self.ble_mgr.send_command(bytes(pkt), "Time Sync"))

    def on_view_sensors_click(self):
        self.go("sensors")

    def _on_sensor_imu_data(self, data):
        """sig_imu_data {sensor_id: {"quat": (qw,qx,qy,qz), "status": n}} → parser + dashboard"""
        self.live.on_imu(data)
        for sid, info in data.items():
            if not isinstance(sid, int) or not 1 <= sid <= 13 or 'quat' not in info:
                continue
            q = info['quat']
            s = self._sensor_parser.get_sensor(sid)
            if s and len(q) >= 4:
                s.update(q[0], q[1], q[2], q[3], info.get('status', 0))
                self._sensor_parser.sig_sensor_updated.emit(sid)

    # ---------- recording ----------
    def on_toggle_record_click(self):
        """切换录制，命令0x01开始/0x02停止；实际状态以设备上报sig_recording_state为准"""
        if not self.ble_mgr.is_connected():
            return
        want_start = not self._is_recording
        self.on_recording_state_changed(want_start)
        pkt = bytearray([0x01 if want_start else 0x02])
        pkt.extend((0).to_bytes(2, "little"))
        self.append_log(f"Send BLE cmd: {'Start Record' if want_start else 'Stop Record'}")
        asyncio.get_running_loop().create_task(self.ble_mgr.send_command(bytes(pkt), "ToggleRecord"))

    def on_recording_state_changed(self, is_rec: bool):
        self._is_recording = bool(is_rec)
        self._update_rec_ui()

    def _update_rec_ui(self):
        self.live.set_recording(self._is_recording)

    # ---------- avatar ----------
    def on_avatar_click(self):
        dlg = AvatarSelectDialog(self._current_avatar, parent=self)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            selected = dlg.get_selected()
            if selected and selected != self._current_avatar:
                self._current_avatar = selected
                self.skeleton_view.set_avatar(selected)
                set_config_avatar(selected)
                self.append_log(f'Avatar changed to: {selected}')

    # ---------- playback ----------
    def on_open_bvh_click(self):
        last_dir = get_config_last_bvh_dir()
        file_path, _ = QFileDialog.getOpenFileName(self, "Open BVH File", last_dir, "BVH Files (*.bvh);;All Files (*)")
        if not file_path:
            return
        set_config_last_bvh_dir(os.path.dirname(file_path))
        if self.skeleton_view.load_bvh(file_path):
            self.append_log(f"[BVH] Loaded: {file_path}")
        else:
            self.append_log(f"[BVH] Failed to load: {file_path}")
        self._update_bvh_ui()

    def on_bvh_play_click(self):
        if not self.skeleton_view.is_bvh_mode():
            return
        if self.skeleton_view._bvh_player.playing:
            self.skeleton_view.pause_bvh()
        else:
            self.skeleton_view.play_bvh()

    def on_bvh_stop_click(self):
        self.skeleton_view.stop_bvh()
        self.live.slider_bvh.setValue(0)
        self._update_bvh_ui()

    def on_bvh_speed_changed(self, index):
        self.skeleton_view.set_bvh_speed([0.5, 1.0, 1.5, 2.0, 4.0][index])

    def on_bvh_loop_changed(self, state):
        self.skeleton_view.set_bvh_loop(state == Qt.CheckState.Checked.value)

    def on_bvh_retarget_changed(self, state):
        enabled = state == Qt.CheckState.Checked.value
        self.skeleton_view.set_bvh_retarget(enabled)
        self.append_log("[BVH] Remap Virdyn: " + ("ON" if enabled else "OFF"))

    def on_bvh_slider_moved(self, value):
        total = self.skeleton_view._bvh_player.num_frames
        if total > 0:
            self.skeleton_view.seek_bvh(int(value / 1000 * (total - 1)))

    def _update_bvh_ui(self):
        lv = self.live
        if lv.mode != "playback":
            return
        loaded = self.skeleton_view.is_bvh_mode() and self.skeleton_view._bvh_player.num_frames > 0
        for w in (lv.btn_bvh_play, lv.btn_bvh_stop, lv.slider_bvh):
            w.setEnabled(loaded)
        if not loaded:
            lv.tag_file.setText("No file loaded")
            for k in lv.kv_file.vals:
                lv.kv_file.set(k, "·")
            lv.lbl_bvh_time.setText("00:00 / 00:00")
            lv.btn_bvh_play.setText("Play")
            return
        info = self.skeleton_view.get_bvh_info()
        name = os.path.basename(info['file_path'])
        size_kb = info['file_size'] / 1024
        fps = 1.0 / info['frame_time'] if info['frame_time'] > 0 else 0
        cur, total = info['current_time'], info['total_time']
        lv.tag_file.setText(name)
        lv.kv_file.set("Name", name)
        lv.kv_file.set("Size", f"{size_kb / 1024:.1f} MB" if size_kb > 1024 else f"{size_kb:.0f} KB")
        lv.kv_file.set("Joints", str(info['num_joints']))
        lv.kv_file.set("Frames", f"{info['current_frame'] + 1} / {info['num_frames']}")
        lv.kv_file.set("Frame rate", f"{fps:.1f} fps")
        lv.kv_file.set("Length", f"{int(total // 60):02d}:{int(total % 60):02d}")
        lv.lbl_bvh_time.setText(f"{int(cur // 60):02d}:{int(cur % 60):02d} / {int(total // 60):02d}:{int(total % 60):02d}")
        if not lv.slider_bvh.isSliderDown():
            lv.slider_bvh.setValue(int(info['progress'] * 1000))
        lv.btn_bvh_play.setText("Pause" if info['playing'] else "Play")
