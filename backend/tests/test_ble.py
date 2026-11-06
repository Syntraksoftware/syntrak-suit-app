from backend.ble.commands import record_packet, sync_time_packet
from backend.ble.sensors import SensorData


def test_record_packets():
    assert record_packet(True) == b"\x01\x00\x00"
    assert record_packet(False) == b"\x02\x00\x00"


def test_sync_time_packet():
    assert sync_time_packet(1793961398, 28800) == (
        bytes([0x07]) + (8).to_bytes(2, "little") + (1793961398).to_bytes(4, "little") + (28800).to_bytes(4, "little", signed=True))
    assert sync_time_packet(1793961398, -18000)[-4:] == (-18000).to_bytes(4, "little", signed=True)


def test_status_bits_from_the_suit():       # 0x11 / 0x13 are what the suit sends today
    s = SensorData(10)
    s.update(0.06, -0.67, 0.05, -0.74, 0x11)
    assert s.is_running and s.is_stationary and not s.is_cal_valid and s.is_fresh


def test_old_import_paths_still_work():
    import ble_manager, sensor_data_parser, download_manager
    from backend.ble.manager import BleManager
    from backend.files.download import DownloadManager
    assert ble_manager.BleManager is BleManager and download_manager.DownloadManager is DownloadManager
    assert sensor_data_parser.SensorDataParser.__module__ == "backend.ble.sensors"


def test_old_firmware_packet_has_no_frame_cnt(qapp):
    """166-byte angle payload (old firmware): no frame counter, so no frame_cnt key at all."""
    from backend.ble.manager import BleManager
    m, got = BleManager(), []
    m.sig_angle_data.connect(got.append)
    payload = bytes(166)
    pkt = bytes([0x01]) + len(payload).to_bytes(2, "little") + payload
    m._on_notify_real(None, bytes([0x03]) + len(pkt).to_bytes(2, "little") + (0).to_bytes(2, "little") + pkt)
    assert got and "frame_cnt" not in got[0]
