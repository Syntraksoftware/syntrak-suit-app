"""SD card command packets (same bytes as ui/bvh_file_dialog.py builds) and the file-chunk payload."""

CMD_LIST_DIR = 0x03
CMD_FILE_SELECT = 0x04
CMD_FILE_DELETE = 0x06
CMD_SAVE_REMARK = 0x09
CMD_DELETE_DIR = 0x0B
REMARK_MAX = 200


def packet(cmd: int, payload: bytes = b"") -> bytes:
    return bytes([cmd]) + len(payload).to_bytes(2, "little") + payload


def list_dir_packet(path: str) -> bytes:
    return packet(CMD_LIST_DIR, path.encode("utf-8"))


def select_packet(path: str) -> bytes:
    return packet(CMD_FILE_SELECT, path.encode("utf-8"))


def delete_packet(path: str, is_dir: bool) -> bytes:
    return packet(CMD_DELETE_DIR if is_dir else CMD_FILE_DELETE, path.encode("utf-8"))


def remark_packet(path: str, text: str) -> bytes:
    p, t = path.encode("utf-8"), text[:REMARK_MAX].encode("utf-8")
    return packet(CMD_SAVE_REMARK, len(p).to_bytes(2, "little") + p + len(t).to_bytes(2, "little") + t)


def parse_chunk(payload: bytes):
    """total LE4, offset LE4, len LE2, data → (total, offset, data); None if too short."""
    if len(payload) < 10:
        return None
    n = int.from_bytes(payload[8:10], "little")
    return int.from_bytes(payload[0:4], "little"), int.from_bytes(payload[4:8], "little"), payload[10:10 + n]
