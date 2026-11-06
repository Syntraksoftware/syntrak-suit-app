"""Live / Playback workbench (mockup idea 01): suit · link · sensors | 3D + trace | joint angles · log.
One page with two modes, because the Qt3D view is a native window and must not be moved between pages."""
import time
from collections import deque
from PyQt6.QtWidgets import (QWidget, QFrame, QVBoxLayout, QHBoxLayout, QGridLayout, QSplitter, QListWidget,
                             QPlainTextEdit, QCheckBox, QSlider, QComboBox, QScrollArea, QSizePolicy)
from PyQt6.QtCore import Qt, QTimer
import pyqtgraph as pg

import log_util
from ui import theme
from ui.widgets import Panel, KV, Big, label, tag, set_tone, button

NAMES = {1: "Waist", 2: "L hip", 3: "R hip", 4: "L thigh", 5: "R thigh", 6: "L shin", 7: "R shin",
         8: "L shoulder", 9: "R shoulder", 10: "L upper arm", 11: "R upper arm", 12: "L forearm", 13: "R forearm"}
SHORT = {8: "L shoulder", 9: "R shoulder", 10: "L up arm", 11: "R up arm", 12: "L forearm", 13: "R forearm"}
TRACE_SECONDS = 10
TRACE_LEN = 20 * TRACE_SECONDS          # angle packets arrive at 20 Hz
REFRESH_MS = 200                        # panels at 5 Hz; only the 3D runs at full rate


def column(*widgets, stretch_last=False):
    w = QWidget()
    lay = QVBoxLayout(w)
    lay.setContentsMargins(0, 0, 0, 0)
    lay.setSpacing(10)
    for x in widgets:
        lay.addWidget(x)
    if not stretch_last:
        lay.addStretch()
    return w


class LivePage(QWidget):
    def __init__(self, skeleton_view, sensor_parser_getter):
        super().__init__()
        self.skeleton = skeleton_view
        self.parser = sensor_parser_getter         # callable: the SensorDataParser while connected, else None
        self.mode = "live"
        self.connected = False

        # what the panels show, fed by MainWindow
        self.angles = {}                           # sensor id -> [y, x, z] as the suit sent them
        self.frame = None
        self.trace_sid = 10
        self.trace = {sid: deque(maxlen=TRACE_LEN) for sid in NAMES}
        self._n_angle = self._n_imu = 0
        self._n_imu_by = {}
        self._frame_at_tick = None
        self._tick = time.monotonic()
        self.rate = {"angle": 0.0, "imu": 0.0, "frames": 0.0, "by": {}}

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)
        root.addWidget(self._subbar())

        split = QSplitter(Qt.Orientation.Horizontal)
        split.setContentsMargins(10, 10, 10, 10)
        split.setHandleWidth(10)
        split.addWidget(self._left())
        split.addWidget(self._centre())
        split.addWidget(self._right())
        split.setStretchFactor(1, 1)
        split.setSizes([270, 680, 310])
        wrap = QWidget()
        wl = QVBoxLayout(wrap)
        wl.setContentsMargins(10, 10, 10, 10)
        wl.addWidget(split)
        root.addWidget(wrap, 1)

        self._timer = QTimer(self)
        self._timer.timeout.connect(self.refresh)
        self._timer.start(REFRESH_MS)
        self.set_connected(False)
        self.set_mode("live")

    # ---------- layout ----------
    def _subbar(self):
        bar = QFrame()
        bar.setObjectName("subbar")
        bar.setFixedHeight(46)
        h = QHBoxLayout(bar)
        h.setContentsMargins(22, 0, 22, 0)
        h.setSpacing(8)
        self.tag_conn = tag("Not connected", "warn")
        self.tag_offline = tag("")
        self.tag_cal = tag("")
        self.tag_rate = tag("")
        self.tag_file = tag("No file loaded")
        for t in (self.tag_conn, self.tag_offline, self.tag_cal, self.tag_rate, self.tag_file):
            h.addWidget(t)
        h.addStretch()
        self.btn_sync = button("Sync time")
        self.btn_rec = button("●  Start recording", pri=True)
        self.btn_open = button("Open BVH…", pri=True)
        for b in (self.btn_sync, self.btn_rec, self.btn_open):
            h.addWidget(b)
        return bar

    def _left(self):
        # Connect (while disconnected)
        self.p_connect = Panel("Connect", "Suit")
        self.btn_scan = button("Scan for suits")
        self.list_devices = QListWidget()
        self.list_devices.setMinimumHeight(120)
        self.btn_connect = button("Connect", pri=True)
        for w in (self.btn_scan, self.list_devices, self.btn_connect):
            self.p_connect.body.addWidget(w)
        self.p_connect.body.addWidget(label("Double-click a suit to connect.", "hint"))

        # Suit
        self.p_suit = Panel("Suit")
        tiles = QHBoxLayout()
        self.big_bat, self.big_online, self.big_rec = Big("Battery"), Big("Online"), Big("Rec")
        for b in (self.big_bat, self.big_online, self.big_rec):
            tiles.addWidget(b)
        self.p_suit.body.addLayout(tiles)
        self.kv_suit = KV(["Hardware", "Firmware", "ID"])
        self.p_suit.body.addWidget(self.kv_suit)
        self.btn_disconnect = button("Disconnect")
        self.p_suit.body.addWidget(self.btn_disconnect)

        # Link
        self.p_link = Panel("Link", "last second")
        self.kv_link = KV(["Angle packets", "IMU notifies", "Suit frame", "Suit frames"])
        self.p_link.body.addWidget(self.kv_link)

        # Sensors
        self.p_sensors = Panel("Sensors")
        g = QGridLayout()
        g.setVerticalSpacing(2)
        self.sensor_rows = {}
        for i, sid in enumerate(NAMES):
            dot, name, rate, state = label("●"), label(f"S{sid}  {NAMES[sid]}", "k"), label("", "hint"), label("", "hint")
            rate.setAlignment(Qt.AlignmentFlag.AlignRight)
            state.setAlignment(Qt.AlignmentFlag.AlignRight)
            for c, w in enumerate((dot, name, rate, state)):
                g.addWidget(w, i, c)
            self.sensor_rows[sid] = (dot, name, rate, state)
        g.setColumnStretch(1, 1)
        self.p_sensors.body.addLayout(g)

        # Playback: the loaded file
        self.p_file = Panel("File")
        self.kv_file = KV(["Name", "Size", "Joints", "Frames", "Frame rate", "Length"])
        self.p_file.body.addWidget(self.kv_file)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        scroll.setWidget(column(self.p_connect, self.p_suit, self.p_link, self.p_sensors, self.p_file))
        scroll.setMinimumWidth(230)
        return scroll

    def _centre(self):
        stage = QFrame()
        stage.setObjectName("stage")
        sl = QVBoxLayout(stage)
        sl.setContentsMargins(4, 4, 4, 4)
        sl.addWidget(self.skeleton)

        # Live: the selected joint's angles over the last seconds
        self.p_trace = Panel(f"S{self.trace_sid} {NAMES[self.trace_sid]}", f"last {TRACE_SECONDS} s")
        pg.setConfigOptions(antialias=True)
        self.plot = pg.PlotWidget(background=theme.PANEL)
        self.plot.setFixedHeight(120)
        self.plot.hideAxis("bottom")
        self.plot.getAxis("left").setTextPen(theme.FAINT)
        self.plot.getAxis("left").setPen(theme.FAINT)
        self.plot.setMouseEnabled(False, False)
        self.plot.setMenuEnabled(False)
        self.curves = [self.plot.plot(pen=pg.mkPen(c, width=1.6)) for c in (theme.EST, theme.DEV, theme.FLAT)]
        self.p_trace.body.addWidget(self.plot)
        legend = QHBoxLayout()
        self.legend = [label("", "k") for _ in range(3)]
        for l, c, axis in zip(self.legend, (theme.EST, theme.DEV, theme.FLAT), "YXZ"):
            l.setProperty("axis", axis)
            l.setStyleSheet(f"color: {c};")
            legend.addWidget(l)
        legend.addStretch()
        legend.addWidget(label("Click a joint on the right to trace it", "hint"))
        self.p_trace.body.addLayout(legend)

        # Playback controls
        self.p_bvh = Panel("Playback")
        row = QHBoxLayout()
        self.lbl_bvh_time = label("00:00 / 00:00", "k")
        self.slider_bvh = QSlider(Qt.Orientation.Horizontal)
        self.slider_bvh.setRange(0, 1000)
        row.addWidget(self.lbl_bvh_time)
        row.addWidget(self.slider_bvh, 1)
        self.p_bvh.body.addLayout(row)
        ctrl = QHBoxLayout()
        self.btn_bvh_play = button("Play", pri=True)
        self.btn_bvh_stop = button("Stop")
        self.cmb_bvh_speed = QComboBox()
        self.cmb_bvh_speed.addItems(["0.5x", "1x", "1.5x", "2x", "4x"])
        self.cmb_bvh_speed.setCurrentIndex(1)
        self.chk_bvh_loop = QCheckBox("Loop")
        self.chk_bvh_loop.setChecked(True)
        self.chk_bvh_retarget = QCheckBox("Remap Virdyn BVH")
        self.chk_bvh_retarget.setToolTip("Remap Virdyn BVH format to our skeleton")
        for w in (self.btn_bvh_play, self.btn_bvh_stop, label("Speed", "k"), self.cmb_bvh_speed, self.chk_bvh_loop, self.chk_bvh_retarget):
            ctrl.addWidget(w)
        ctrl.addStretch()
        self.p_bvh.body.addLayout(ctrl)

        c = column(stage, self.p_trace, self.p_bvh, stretch_last=True)
        c.layout().setStretch(0, 1)
        return c

    def _right(self):
        self.p_joints = Panel("Joint angles", "°")
        g = QGridLayout()
        g.setVerticalSpacing(2)
        g.setHorizontalSpacing(10)
        for c, h in enumerate(("JOINT", "Y", "X", "Z")):
            hl = label(h, "pt")
            if c:
                hl.setAlignment(Qt.AlignmentFlag.AlignRight)
            g.addWidget(hl, 0, c)
        self.joint_rows = {}
        for r, sid in enumerate(NAMES, start=1):
            name = button(f"S{sid}  {SHORT.get(sid, NAMES[sid])}")
            name.setToolTip(f"S{sid} {NAMES[sid]} · click to trace")
            name.setFlat(True)
            name.setStyleSheet("QPushButton { border: 0; padding: 1px 0; text-align: left; background: transparent; }"
                               f"QPushButton:hover {{ color: {theme.EST}; }}")
            name.clicked.connect(lambda _, s=sid: self.select_trace(s))
            vals = [label("·", "v") for _ in range(3)]
            g.addWidget(name, r, 0)
            for c, v in enumerate(vals, start=1):
                v.setAlignment(Qt.AlignmentFlag.AlignRight)
                v.setMinimumWidth(52)
                g.addWidget(v, r, c)
            self.joint_rows[sid] = (name, vals)
        g.setColumnStretch(0, 1)
        self.p_joints.body.addLayout(g)
        self.p_joints.body.addWidget(label("Orange: beyond ±180°", "hint"))

        self.p_log = Panel("Log").grow()
        self.chk_debug_log = QCheckBox("Debug log (slower)")
        self.chk_debug_log.setToolTip("Writes angle_log.txt and prints to the console; off keeps the animation smooth")
        self.chk_debug_log.setChecked(log_util.DEBUG_LOG)
        self.chk_debug_log.toggled.connect(lambda on: setattr(log_util, "DEBUG_LOG", on))
        # ponytail: plain text + line cap; the old unbounded QTextEdit slowed the app the longer it ran
        self.text_log = QPlainTextEdit()
        self.text_log.setObjectName("log")
        self.text_log.setReadOnly(True)
        self.text_log.setMaximumBlockCount(2000)
        self.p_log.body.addWidget(self.chk_debug_log)
        self.p_log.body.addWidget(self.text_log, 1)

        c = column(self.p_joints, self.p_log, stretch_last=True)
        c.layout().setStretch(1, 1)
        c.setMinimumWidth(300)
        return c

    # ---------- state from MainWindow ----------
    def set_mode(self, mode):
        self.mode = mode
        live = mode == "live"
        for w in (self.p_trace, self.p_link, self.p_sensors, self.tag_offline, self.tag_cal, self.tag_rate, self.btn_sync, self.btn_rec):
            w.setVisible(live and self.connected)
        self.p_connect.setVisible(live and not self.connected)
        self.p_suit.setVisible(live and self.connected)
        self.tag_conn.setVisible(live)
        for w in (self.p_bvh, self.p_file, self.tag_file, self.btn_open):
            w.setVisible(not live)

    def set_connected(self, on):
        self.connected = on
        self.tag_conn.setText("Connected" if on else "Not connected")
        set_tone(self.tag_conn, "ok" if on else "warn")
        if not on:
            self.angles.clear()
            self.frame = None
            for d in self.trace.values():
                d.clear()
        self.set_mode(self.mode)

    def set_device(self, hw, fw, name, bat, addr):
        self.kv_suit.set("Hardware", hw)
        self.kv_suit.set("Firmware", fw)
        self.kv_suit.set("ID", (addr or "·")[:8])
        self.p_suit.set_note(name.replace("Syntrak", "").strip() or "Suit")
        bat = max(0, min(100, bat))
        self.big_bat.set(f"{bat}%", "bad" if bat < 20 else "warn" if bat <= 50 else None)

    def set_recording(self, on):
        self.big_rec.set("on" if on else "off", "bad" if on else "faint")
        self.btn_rec.setText("■  Stop recording" if on else "●  Start recording")

    def on_angles(self, d):
        """sig_angle_data: {sid: [y, x, z], 'frame_cnt': n}. Connected before the 3D view's slot, which pops frame_cnt."""
        self._n_angle += 1
        self.frame = d.get("frame_cnt", self.frame)
        for sid, v in d.items():
            if sid in self.trace:
                self.angles[sid] = v
                self.trace[sid].append(v)

    def on_imu(self, data):
        self._n_imu += 1
        for sid in data:
            self._n_imu_by[sid] = self._n_imu_by.get(sid, 0) + 1

    def select_trace(self, sid):
        self.trace_sid = sid
        self.p_trace.head.setText(f"S{sid} {NAMES[sid]}".upper())
        self.refresh()

    def append_log(self, msg):
        self.text_log.appendPlainText("- " + msg)

    # ---------- 5 Hz refresh ----------
    def refresh(self):
        if not self.isVisible():
            return
        now = time.monotonic()
        if now - self._tick >= 1.0:
            dt = now - self._tick
            frames = None if self._frame_at_tick is None or self.frame is None else (self.frame - self._frame_at_tick) / dt
            self.rate = {"angle": self._n_angle / dt, "imu": self._n_imu / dt, "frames": frames,
                         "by": {k: v / dt for k, v in self._n_imu_by.items()}}
            self._n_angle = self._n_imu = 0
            self._n_imu_by = {}
            self._frame_at_tick = self.frame
            self._tick = now
        if self.mode == "live":
            if self.connected:
                self._refresh_live()
            self._refresh_joints(self.angles)
        else:
            # ponytail: reads the 3D view's own angle cache (read-only) for the playing file
            self._refresh_joints({k: v for k, v in self.skeleton._angles.items() if isinstance(k, int)})

    def _refresh_live(self):
        r = self.rate
        self.kv_link.set("Angle packets", f"{r['angle']:.1f} /s")
        self.kv_link.set("IMU notifies", f"{r['imu']:.0f} /s")
        self.kv_link.set("Suit frame", "·" if self.frame is None else str(self.frame))
        fr = r["frames"]
        # each angle packet should carry a new suit frame; fewer means repeats or a slow counter
        self.kv_link.set("Suit frames", "·" if fr is None else f"{fr:.1f} /s",
                         "warn" if fr is not None and r["angle"] > 0 and fr < r["angle"] * 0.9 else None)
        self.tag_rate.setText(f"{r['angle']:.1f} Hz")

        parser = self.parser()
        online = cal = 0
        for sid, (dot, name, rate, state) in self.sensor_rows.items():
            s = parser.get_sensor(sid) if parser else None
            live = bool(s and s.is_fresh)
            online += live
            cal += bool(live and s.is_cal_valid)
            dot.setStyleSheet(f"color: {theme.OK if live else theme.LINE_STRONG};")
            name.setStyleSheet("" if live else f"color: {theme.FAINT};")
            rate.setText(f"{r['by'].get(sid, 0):.0f}/s" if live else "off")
            state.setText(("still" if s.is_stationary else "moving") if live else "")
        off = 13 - online
        self.big_online.set(f"{online}/13", "warn" if off else None)
        self.p_sensors.set_note(f"{online} of 13 online")
        self.tag_offline.setText(f"{off} sensors offline" if off else "All 13 online")
        set_tone(self.tag_offline, "warn" if off else "ok")
        self.tag_cal.setText("Calibrated" if online and cal == online else "Not calibrated")
        set_tone(self.tag_cal, "ok" if online and cal == online else "warn")

        buf = self.trace[self.trace_sid]
        for i, (curve, lbl) in enumerate(zip(self.curves, self.legend)):
            curve.setData([v[i] for v in buf])
            lbl.setText(f"{lbl.property('axis')} {buf[-1][i]:.1f}°" if buf else lbl.property("axis"))

    def _refresh_joints(self, angles):
        for sid, (name, vals) in self.joint_rows.items():
            v = angles.get(sid)
            for i, l in enumerate(vals):
                if v is None:
                    l.setText("·")
                    l.setStyleSheet(f"color: {theme.FAINT};")
                else:
                    l.setText(f"{v[i]:.1f}")
                    l.setStyleSheet(f"color: {theme.WARN};" if abs(v[i]) > 180 else "")
