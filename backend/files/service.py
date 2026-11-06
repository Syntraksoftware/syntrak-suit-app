"""SD card service for the app: browse, remarks, delete, download (the existing DownloadManager does the transfer).

Downloads live here, in the backend, so they keep going whatever page the app is on.
Needs a QApplication (DownloadManager uses QTimer).
"""
import json
import os

from backend.files.commands import list_dir_packet, select_packet, delete_packet, remark_packet, parse_chunk
from backend.files.download import DownloadManager

DEFAULT_DIR = os.path.join(os.path.expanduser("~"), "Desktop", "bvhdownload")


class Files:
    def __init__(self, send, download_dir: str = DEFAULT_DIR):
        self.send = send                  # send(packet: bytes): queue a command to the suit
        self.download_dir = download_dir
        self.on_change = lambda: None     # called when a download's status or progress changes
        self._selected = None
        self._mgr = None

    # ---- commands
    def list_dir(self, path: str):
        self.send(list_dir_packet(path))

    def select(self, path: str):
        self._selected = path
        self.send(select_packet(path))

    def save_remark(self, path: str, text: str):
        self.send(remark_packet(path, text))

    def delete(self, path: str, is_dir: bool):
        self.send(delete_packet(path, is_dir))

    def set_download_dir(self, path: str):
        self.download_dir = os.path.expanduser(path)

    def download(self, path: str) -> None:
        if self._mgr is None:
            self._mgr = DownloadManager(self.send)
        os.makedirs(self.download_dir, exist_ok=True)
        task = self._mgr.add_task(path, os.path.join(self.download_dir, os.path.basename(path)))
        task.status_changed.connect(lambda *_: self.on_change())
        task.progress_changed.connect(lambda *_: self.on_change())
        self.on_change()

    # ---- suit replies
    def on_list(self, payload: bytes) -> dict:
        data = json.loads(payload.decode("utf-8", errors="replace"))
        return {"type": "files", "path": data.get("path"), "items": data.get("items", [])}

    def on_remark(self, payload: bytes) -> dict:
        return {"type": "remark", "path": self._selected, "text": payload.decode("utf-8", errors="ignore")[:200]}

    def on_chunk(self, payload: bytes):
        c = parse_chunk(payload)
        if c and self._mgr:
            self._mgr.on_data_chunk(*c)

    def on_batch_end(self, next_offset: int):
        if self._mgr:
            self._mgr.on_batch_end(next_offset)

    def downloads(self) -> dict:
        tasks = self._mgr.tasks if self._mgr else []
        return {"type": "downloads", "dir": self.download_dir,
                "tasks": [{"remote": t.remote_path, "local": t.save_path, "status": t.status,
                           "received": t.received_size, "total": t.total_size} for t in tasks]}
