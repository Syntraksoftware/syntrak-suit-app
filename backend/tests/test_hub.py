from backend.hub import classify

IMU10 = {10: {"online": True, "quat": (0.06, -0.67, 0.05, -0.74), "status": 0x11}}


def test_pose_message(hub):
    m = hub.on_angles({1: [10.0, 0.0, 0.0], "frame_cnt": 2516})
    assert m == {"type": "pose", "frame": 2516, "bones": {"Hips": [1, 0, 0, 0]}, "source": "leo", "angles": {"1": [10.0, 0.0, 0.0]}}


def test_old_firmware_packet_has_no_frame(hub):
    assert hub.on_angles({1: [0.0, 0.0, 0.0]})["frame"] is None


def test_sensor_health_and_rates(hub):
    hub.on_imu(IMU10, now=99.5)
    hub.sensors(now=100.0)                    # starts the rate window
    for _ in range(20):
        hub.on_imu(IMU10, now=100.5)
    m = hub.sensors(now=101.0)                # 20 notifies in 1.0 s
    s10 = m["sensors"]["10"]
    assert s10["online"] and s10["still"] and s10["status"] == 0x11 and s10["rate"] == 20.0
    assert s10["q"] == [0.06, -0.67, 0.05, -0.74]
    assert m["sensors"]["2"]["online"] is False
    assert m["link"]["imu_hz"] == 20.0


def test_sensor_goes_offline_after_two_seconds(hub):
    hub.on_imu(IMU10, now=100.0)
    assert hub.sensors(now=101.9)["sensors"]["10"]["online"] is True
    assert hub.sensors(now=102.1)["sensors"]["10"]["online"] is False


def test_disconnect_clears_suit_state(hub):
    hub.set_connected("57F7BFCA")
    hub.set_device("HW_V0.1", "SW_V1.0_202608", "Syntrak Ski Motion Cap Suit Gen1", 100)
    hub.set_recording(True)
    hub.set_connected(None)
    st = hub.state()
    assert st["connected"] is False and st["device"] is None and st["recording"] is False


def test_state_lists_found_devices(hub):
    hub.set_scanning(True)
    hub.add_device("57F7BFCA-3AE8", "Syntrak Ski Motion Cap Suit Gen1")
    hub.add_device("57F7BFCA-3AE8", "Syntrak Ski Motion Cap Suit Gen1")   # reported twice
    st = hub.state()
    assert st["scanning"] is True
    assert st["devices"] == [{"address": "57F7BFCA-3AE8", "name": "Syntrak Ski Motion Cap Suit Gen1"}]


def test_classify():
    assert classify("[FW] boot ok") == "firmware"
    assert classify("[FileMgr] upload done") == "files"
    assert classify("Update conn params failed: x") == "warn"
    assert classify("[ANGLES] [HOST..] S1:0/0/0") == "debug"
    assert classify("Device connect success") == "suit"


def test_log_message(hub):
    assert hub.log("[FW] boot ok") == {"type": "log", "source": "firmware", "line": "[FW] boot ok"}


def test_classify_moves_connection_detail_out_of_the_way():
    # the characteristic dump and reply sizes are for developers; the Mac's conn params line is expected, not a warning
    assert classify("===== Discovered Characteristics =====") == "debug"
    assert classify("Char UUID: c0b0a090-8070-6050-4030-2011ddddbbaa | Properties: ['notify', 'read']") == "debug"
    assert classify("[FileList Reply] payload len:702") == "debug"
    assert classify("Update conn params failed: 'BleakClientCoreBluetooth' object has no attribute 'update_connection_parameters'") == "debug"
    assert classify("Device connect success") == "suit"
    assert classify("[FileMgr] delete ok") == "files"


def test_log_lines_read_as_plain_english(hub):
    hub.add_device("57F7BFCA-3AE8", "Syntrak-A1")
    say = lambda line: hub.log(line)["line"]
    assert say("Start scanning Bluetooth devices start with syntrak...") == "Scanning for suits…"
    assert say("0 Syntrak devices found") == "No suits found"
    assert say("1 Syntrak devices found") == "Found 1 suit"
    assert say("3 Syntrak devices found") == "Found 3 suits"
    assert say("Start connecting to: 57F7BFCA-3AE8") == "Connecting to Syntrak-A1…"
    assert say("Start connecting to: FFFF") == "Connecting to FFFF…"          # not in the scan list: the address
    assert say("Device connect success") == "Connected to the suit"
    assert say("[FW] boot ok") == "[FW] boot ok"                              # anything else stays as it was
    m = hub.log("Connection failed: timeout")
    assert m == {"type": "log", "source": "warn", "line": "Couldn't connect: timeout",
                 "detail": {"raw": "Connection failed: timeout"}}


def test_a_log_line_notes_what_was_going_on(hub):
    hub.set_connected("AA")
    hub.set_device("HW", "hub-os 936e486", "Syntrak_G1", 0)
    hub.set_recording(True)
    hub.on_imu({7: {"quat": [1, 0, 0, 0]}})
    d = hub.log("BLE disconnected unexpectedly: AA")["detail"]
    assert d["fw"] == "hub-os 936e486" and d["recording"] and d["pods"] == [7] and d["linked_s"] == 0 and "trace" not in d
    try:
        raise OSError("disk full")
    except OSError as e:
        assert "disk full" in hub.log(f"save failed: {e}")["detail"]["trace"]
