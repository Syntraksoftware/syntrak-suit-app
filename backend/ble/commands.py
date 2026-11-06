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
