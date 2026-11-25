"""SD card service for the app: browse, remarks, delete, download (the existing DownloadManager does the transfer).

Downloads live here, in the backend, so they keep going whatever page the app is on.
Needs a QApplication (DownloadManager uses QTimer).
"""
import json
import os

from backend.files.commands import list_dir_packet, select_packet, delete_packet, remark_packet, parse_chunk
from backend.files.download import CMD_FILE_UPLOAD, CMD_FILE_UPLOAD_COMPRESSED, DownloadManager, DownloadStatus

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
        return self.send(remark_packet(path, text))   # the send's future: the server tells the app how it went

    def delete(self, path: str, is_dir: bool):
        self.send(delete_packet(path, is_dir))

    def set_download_dir(self, path: str):
        self.download_dir = os.path.expanduser(path)

    def download(self, path: str) -> None:
        """Start a download, or carry on one that stopped (paused, failed, or a half file left on disk)."""
        old = self._task(path)
        if old is not None and old.status in (DownloadStatus.PAUSED, DownloadStatus.FAILED):
            return self.resume(path)
        if old is not None and old.status in (DownloadStatus.DOWNLOADING, DownloadStatus.PENDING):
            return                                    # already on its way: a second task would write the same file
        if self._mgr is None:
            self._mgr = DownloadManager(self.send)
        # every day folder has a 1.bvh: keep the day folder so two of them never share a file
        folder = os.path.join(self.download_dir, os.path.basename(os.path.dirname(path)))
        os.makedirs(folder, exist_ok=True)
        task = self._mgr.add_task(path, os.path.join(folder, os.path.basename(path)))
        task.status_changed.connect(lambda *_: self.on_change())
        task.progress_changed.connect(lambda *_: self.on_change())
        if task.status == DownloadStatus.PAUSED:      # a .downloading file was already there: continue it
            self._mgr.resume_task(task)
        self.on_change()

    def pause(self, path: str) -> None:
        t = self._task(path)
        if t is not None and t.status == DownloadStatus.DOWNLOADING:
            t.pause()

    def resume(self, path: str) -> None:
        """Continue from the bytes already on disk (a failed task resumes the same way)."""
        t = self._task(path)
        if t is None:
            return
        if t.status == DownloadStatus.FAILED:
            t.status = DownloadStatus.PAUSED
            t._retry_count = 0                      # it gave up after 10 tries; give the resume a fresh 10
        self._mgr.resume_task(t)
        self.on_change()

    def _task(self, path):
        tasks = [t for t in (self._mgr.tasks if self._mgr else []) if t.remote_path == path]
        return tasks[-1] if tasks else None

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

    def on_refused(self, cmd: int):
        """The hub refused a command (hub-os CMD_RESULT). A refused upload sends no data: fail the download
        now, through its own give-up path, instead of retrying for 30 s."""
        t = self._mgr and self._mgr._current_task
        if cmd in (CMD_FILE_UPLOAD, CMD_FILE_UPLOAD_COMPRESSED) and t and t.status == DownloadStatus.DOWNLOADING:
            t._retry_count = t._max_retries
            t._on_timeout()

    def downloads(self) -> dict:
        tasks = self._mgr.tasks if self._mgr else []
        return {"type": "downloads", "dir": self.download_dir,
                "tasks": [{"remote": t.remote_path, "local": t.save_path, "status": t.status,
                           "received": t.received_size, "total": t.total_size} for t in tasks]}
