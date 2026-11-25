"""Command packets for the suit's command channel (2013): cmd_id(1) + param_len(2, LE) + params."""

CMD_START_RECORD = 0x01
CMD_STOP_RECORD = 0x02
CMD_SYNC_TIME = 0x07


def record_packet(on: bool) -> bytes:
    return bytes([CMD_START_RECORD if on else CMD_STOP_RECORD]) + (0).to_bytes(2, "little")


def sync_time_packet(utc_ts: int, tz_offset_sec: int) -> bytes:
    """utc_ts: unix seconds; tz_offset_sec: local minus UTC (e.g. -time.timezone)."""
    return (bytes([CMD_SYNC_TIME]) + (8).to_bytes(2, "little")
            + utc_ts.to_bytes(4, "little") + tz_offset_sec.to_bytes(4, "little", signed=True))


# hub-os calibration (hub-os docs/design/2026-11-23-hub-screens.md, BLE additions)
CAL_CMDS = {"cal_start": 0x0C, "cal_cancel": 0x0D, "cal_redo": 0x0E}


def cal_packet(cmd: str, step: int = 0) -> bytes:
    """cal_start / cal_cancel take no params; cal_redo takes the step, u8 1..3."""
    if cmd == "cal_redo" and step not in (1, 2, 3):
        raise ValueError(f"step {step}")
    param = bytes([step]) if cmd == "cal_redo" else b""
    return bytes([CAL_CMDS[cmd]]) + len(param).to_bytes(2, "little") + param
