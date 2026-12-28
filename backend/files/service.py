"""SD card service for the app: browse the card, and save whole recordings to the Mac.

A recording is every file with its stem (143329.raw .imu .cal .des .bvh), plus the calibration its .des names. The app
sees one row and one task per recording. With the watch on a USB cable files come over it (usb.py), else over Bluetooth
(DownloadManager). Saves run in the backend, so they keep going whatever page the app is on.
Local layout is the card's own: <download dir>/<day>/<file>, as hub-os tools/hub_pull.py and motion's take.py use.
Needs a QApplication (DownloadManager uses QTimer).
"""
import asyncio
import json
import os
import re
import subprocess
import sys
import time

from backend.files import usb
from backend.files.commands import list_dir_packet, select_packet, delete_packet, remark_packet, parse_chunk
from backend.files.download import CMD_FILE_UPLOAD, CMD_FILE_UPLOAD_COMPRESSED, DownloadManager, DownloadStatus as S

DEFAULT_DIR = os.path.join(os.path.expanduser("~"), "Desktop", "bvhdownload")
ROOT = "/sdcard/Syntrak_records"
UNLISTED = (".des", ".cal")         # hub-os sends these when asked by name, but its Bluetooth listing leaves them out
NO_SUCH_FILE = 5                    # hub-os HUB_ERR_PARAM, its answer to a path that isn't there
CAL_NAME = re.compile(r"CAL/\w+")
SHOWN_S = 0.2                       # progress reaches the app this often


def stem_of(name: str) -> str:
    return name.rsplit(".", 1)[0]


def show_file(path: str):
    """In Finder (Explorer on Windows)."""
    subprocess.Popen(["explorer", f"/select,{path}"] if sys.platform == "win32" else ["open", "-R", path])


class Save:
    """One recording on its way to the Mac."""

    def __init__(self, remote: str, names: list[str], via: str):
        self.remote, self.names, self.via = remote, names, via
        self.tasks = []                             # Bluetooth: one DownloadTask per file
        self.optional = set()                       # Bluetooth: remote paths that may not be on the card
        self.big = set()                            # Bluetooth: its files that count for progress, here already or not
        self.status, self.error = S.PENDING, None   # USB: set as it goes; Bluetooth: status is worked out from the tasks
        self.received = self.total = 0              # USB: of the whole recording
        self.started = None


class Files:
    def __init__(self, send, download_dir: str = DEFAULT_DIR, find_port=lambda: None):
        self.send = send                  # send(packet: bytes): queue a command to the suit
        self.download_dir = download_dir
        self.on_change = lambda: None     # called when a save's status or progress changes
        self.on_listed = lambda msg: None # a listing that came over USB
        self.on_problem = lambda text: None
        self.on_dir = lambda path: None   # the download folder was changed
        self.on_saved = lambda path: None # a whole recording is here
        self.hub_os = lambda: False
        self.recording = lambda: False
        self._find_port = find_port
        self._port = None                 # a USB port that may be the watch
        self._not_watch = None            # a port that didn't answer: left alone until it is unplugged or Refresh
        self._usb_lock = asyncio.Lock()
        self._jobs = set()
        self._selected = None
        self._mgr = None
        self._listed = {}                 # folder: {stem: [file names]}
        self._saves: list[Save] = []
        self._told = 0.0
        self._missing = None              # the task the hub just said has no such file

    # ---- the cable
    def check_usb(self):
        """Called every couple of seconds: looks at the list of ports only, opens nothing."""
        port = self._find_port()
        if port is None:
            self._not_watch = None
        if port != self._port:
            self._port = port
            self.on_change()

    @property
    def usb(self) -> bool:
        return self._port is not None and self._port != self._not_watch

    def _spawn(self, job):
        t = asyncio.ensure_future(job)
        self._jobs.add(t)
        t.add_done_callback(self._jobs.discard)

    async def _over_usb(self, work):
        """work(card) in a thread, one at a time."""
        def run():
            with usb.UsbCard(self._port) as card:
                return work(card)
        async with self._usb_lock:
            return await asyncio.to_thread(run)

    # ---- commands
    def list_dir(self, path: str, retry: bool = False):
        if retry:                         # Refresh: give a silent port another chance
            self._not_watch = None
        if self.usb and not self.recording():
            self._spawn(self._list_usb(path))
        else:
            self.send(list_dir_packet(path))

    async def _list_usb(self, path):
        port = self._port
        try:
            entries = await self._over_usb(lambda card: card.ls(path))
        except FileNotFoundError:
            entries = []
        except OSError:                   # not the watch, or busy: use Bluetooth
            self._not_watch = port
            self.on_change()
            self.send(list_dir_packet(path))
            return
        self.on_listed(self._listing(path, entries))

    def select(self, path: str):
        self._selected = path
        self.send(select_packet(path))

    def save_remark(self, path: str, text: str):
        return self.send(remark_packet(path, text))   # the send's future: the server tells the app how it went

    def delete(self, path: str, is_dir: bool):
        self.send(delete_packet(path, is_dir))

    def set_download_dir(self, path: str):
        path = os.path.expanduser(path)
        if not os.path.isabs(path):
            raise ValueError(path)
        os.makedirs(path, exist_ok=True)              # say now that it can't be written, not at the first save
        self.download_dir = path
        self.on_dir(path)
        self.on_change()

    def reveal(self, path: str):
        """Show a saved recording in Finder."""
        folder, stem = self._local(path), os.path.basename(path)
        first = next((os.path.join(folder, n) for n in sorted(os.listdir(folder)) if stem_of(n) == stem), folder)
        show_file(first)

    def _local(self, path: str) -> str:
        """The Mac folder of a file or recording on the card."""
        day = os.path.basename(os.path.dirname(path))
        if day in ("", ".", ".."):
            raise ValueError(path)
        return os.path.join(self.download_dir, day)

    def _progress(self, tell) -> None:
        """A chunk lands over a hundred times a second; the app needs far less."""
        if time.monotonic() - self._told > SHOWN_S:
            self._told = time.monotonic()
            tell()

    # ---- saving a recording
    def save(self, path: str) -> None:
        """Save a recording (<folder>/<stem>), or carry on one that stopped. Files already here are kept."""
        folder, stem = os.path.split(path)
        os.makedirs(self._local(path), exist_ok=True)
        old = self._save(path)
        if old and self._status(old) in (S.DOWNLOADING, S.PENDING):
            return
        if self.recording():
            raise OSError("the watch is recording, stop it first")
        s = Save(path, self._listed.get(folder, {}).get(stem, []), "usb" if self.usb else "bluetooth")
        if s.via == "bluetooth" and not s.names:
            raise ValueError(path)                    # never listed: nothing to ask for
        if old:
            self._saves.remove(old)
        self._saves.append(s)
        if s.via == "usb":
            self._spawn(self._save_usb(s))
        else:
            self._save_bluetooth(s)
        self.on_change()

    async def _save_usb(self, s: Save):
        folder, stem = os.path.split(s.remote)
        loop = asyncio.get_running_loop()

        def files(card, folder, stem):
            try:
                return [(f"{folder}/{n}", size) for n, is_dir, size in card.ls(folder) if not is_dir and stem_of(n) == stem]
            except FileNotFoundError:
                return []

        def copy(card, todo):
            for remote, size in todo:
                local = os.path.join(self._local(remote), os.path.basename(remote))
                os.makedirs(os.path.dirname(local), exist_ok=True)
                before = s.received
                if not (os.path.exists(local) and os.path.getsize(local) == size):
                    def progress(n):
                        s.received = max(s.received, before + n)    # a damaged file is sent again from its start
                        self._progress(lambda: loop.call_soon_threadsafe(self.on_change))
                    card.get(remote, local, progress)
                s.received = before + size

        def work(card):
            s.status, s.started = S.DOWNLOADING, time.monotonic()
            todo = files(card, folder, stem)
            if not todo:
                raise FileNotFoundError("The recording is no longer on the card")
            des = [f for f in todo if f[0].endswith(".des")]
            copy(card, des)                             # first: it names the calibration, so the total is whole from the start
            todo += [f for name in self._calibrations(s.remote)
                     for f in files(card, f"{ROOT}/CAL", os.path.basename(name))]
            s.total = sum(size for _, size in todo)
            copy(card, [f for f in todo if f not in des])

        try:
            await self._over_usb(work)
            s.status = S.COMPLETED
            self.on_saved(s.remote)
        except Exception as e:  # noqa: BLE001  the row must end as failed, whatever went wrong
            s.status, s.error = S.FAILED, str(e) or type(e).__name__
            self.on_problem(f"Saving {stem} failed: {s.error}")
        self.on_change()

    def _calibrations(self, path: str) -> list[str]:
        """What the saved .des names: "Calibration: CAL/20261222_143237+CAL/..." """
        try:
            with open(os.path.join(self._local(path), os.path.basename(path) + ".des"), encoding="utf-8", errors="replace") as f:
                line = next((ln for ln in f if ln.startswith("Calibration:")), "")
        except OSError:
            return []
        return list(dict.fromkeys(CAL_NAME.findall(line)))

    def _save_bluetooth(self, s: Save):
        folder, stem = os.path.split(s.remote)
        extra = [stem + e for e in UNLISTED] if self.hub_os() else []
        s.optional = {f"{folder}/{n}" for n in extra if n not in s.names}
        for name in dict.fromkeys(extra + s.names):     # the small ones first: .des names the calibration
            self._add(s, f"{folder}/{name}")
        self._after_task(s, None)                       # everything may be here already

    def _add(self, s: Save, remote: str):
        """Queue one file of a recording, unless it is here already."""
        if not remote.endswith(UNLISTED):
            s.big.add(remote)
        if os.path.exists(os.path.join(self._local(remote), os.path.basename(remote))):
            return
        if any(t.remote_path == remote for t in s.tasks):
            return
        task = self.download(remote)
        s.tasks.append(task)
        task.status_changed.connect(lambda _: self._after_task(s, task))

    def _after_task(self, s: Save, task):
        """A file ended: once the .des is here, its calibration follows."""
        if task and task.status == S.FAILED and task is self._missing and task in s.tasks:     # not a save this one replaced
            s.tasks.remove(task)                        # this recording has none
            s.big.discard(task.remote_path)
        if task is None or task.status == S.COMPLETED and task.remote_path.endswith(".des"):
            for name in self._calibrations(s.remote) if self.hub_os() else []:
                for ext in (".des", ".cal", ".raw"):
                    remote = f"{ROOT}/{name}{ext}"
                    s.optional.add(remote)
                    self._add(s, remote)
        if self._status(s) == S.COMPLETED:
            self.on_saved(s.remote)
        self.on_change()

    def _status(self, s: Save) -> str:
        if s.via == "usb":
            return s.status
        have = {t.status for t in s.tasks}
        return next((x for x in (S.DOWNLOADING, S.PENDING, S.PAUSED, S.FAILED) if x in have), S.COMPLETED)

    def _save(self, path):
        return next((s for s in self._saves if s.remote == path), None)

    # ---- one file over Bluetooth
    def download(self, path: str):
        """Start a file, or carry on one that stopped (paused or failed). Returns its task."""
        old = self._task(path)
        if old is not None and old.status in (S.PAUSED, S.FAILED):
            self._resume(old)
            return old
        if old is not None and old.status in (S.DOWNLOADING, S.PENDING):
            return old                                # already on its way: a second task would write the same file
        if self._mgr is None:
            self._mgr = DownloadManager(self.send)
        # every day folder has a 1.bvh: keep the day folder so two of them never share a file
        folder = self._local(path)
        os.makedirs(folder, exist_ok=True)
        task = self._mgr.add_task(path, os.path.join(folder, os.path.basename(path)))
        task.progress_changed.connect(lambda *_: self._progress(self.on_change))
        return task

    def pause(self, path: str) -> None:
        """Pause a recording: the file under way and those still queued."""
        s = self._save(path)
        if s and s.via == "bluetooth":
            for t in s.tasks:
                if t.status == S.PENDING:
                    t._set_status(S.PAUSED)
            for t in s.tasks:
                t.pause()                             # only a running one: the next recording's file then starts
            self.on_change()

    def _resume(self, t) -> None:
        """Continue from the bytes already on disk (a failed task resumes the same way)."""
        if t.status == S.FAILED:
            t.status = S.PAUSED
            t._retry_count = 0                        # it gave up after 10 tries; give the resume a fresh 10
        self._mgr.resume_task(t)

    def _task(self, path):
        tasks = [t for t in (self._mgr.tasks if self._mgr else []) if t.remote_path == path]
        return tasks[-1] if tasks else None

    # ---- suit replies
    def on_list(self, payload: bytes) -> dict:
        data = json.loads(payload.decode("utf-8", errors="replace"))
        return self._listing(data.get("path"), [(i["name"], i.get("type") == "dir", None) for i in data.get("items", [])])

    def _listing(self, path: str, entries) -> dict:
        """Folders as they are; files grouped into recordings: {name: stem, type: "rec", files, size, saved}."""
        recs = {}
        for name, is_dir, size in entries:
            if not is_dir:
                recs.setdefault(stem_of(name), {})[name] = size
        self._listed[path] = {stem: sorted(f) for stem, f in recs.items()}
        local = os.path.join(self.download_dir, os.path.basename(path or ""))

        def here(name, size):
            p = os.path.join(local, name)
            return os.path.exists(p) and size in (None, os.path.getsize(p))
        return {"type": "files", "path": path,
                "items": [{"name": n, "type": "dir"} for n, is_dir, _ in entries if is_dir] +
                         [{"name": stem, "type": "rec", "files": sorted(f), "saved": all(here(*x) for x in f.items()),
                           "size": None if None in f.values() else sum(f.values())} for stem, f in recs.items()]}

    def on_remark(self, payload: bytes) -> dict:
        return {"type": "remark", "path": self._selected, "text": payload.decode("utf-8", errors="ignore")[:200]}

    def on_chunk(self, payload: bytes):
        c = parse_chunk(payload)
        if c and self._mgr:
            self._mgr.on_data_chunk(*c)

    def on_batch_end(self, next_offset: int):
        if self._mgr:
            self._mgr.on_batch_end(next_offset)

    def on_refused(self, cmd: int, status: int = 0) -> bool:
        """The hub refused a command (hub-os CMD_RESULT). A refused upload sends no data: fail the download
        now, through its own give-up path, instead of retrying for 30 s. True: only a file that need not exist,
        so nothing to tell the person."""
        t = self._mgr and self._mgr._current_task
        if not (cmd in (CMD_FILE_UPLOAD, CMD_FILE_UPLOAD_COMPRESSED) and t and t.status == S.DOWNLOADING):
            return False
        expected = status == NO_SUCH_FILE and any(t.remote_path in s.optional for s in self._saves)
        if expected:
            self._missing = t
            t._timeout_timer.stop()
            t._close_file()
            os.remove(t.temp_path)                      # the empty half file it opened
            t._set_status(S.FAILED)
        else:
            t._retry_count = t._max_retries
            t._on_timeout()
        return expected

    def downloads(self) -> dict:
        """One task per recording. received / total: USB, the whole recording; Bluetooth, the file under way (file k of n),
        as the hub gives a file's size only once it starts. done: 0 to 1, always of the whole recording; over Bluetooth its
        big files count the same each (.des and .cal are a few hundred bytes). left_s: at the speed so far."""
        return {"type": "downloads", "dir": self.download_dir, "usb": self.usb, "tasks": [self._row(s) for s in self._saves]}

    def _row(self, s: Save) -> dict:
        status, received, total, file, files = self._status(s), s.received, s.total, None, None
        since, had, done = s.started, 0, received / total if total else None
        if s.via == "bluetooth":
            now = next((t for x in (S.DOWNLOADING, S.PAUSED, S.FAILED) for t in s.tasks if t.status == x), None)
            files = len(s.tasks)
            if now:
                file = 1 + sum(t.status == S.COMPLETED for t in s.tasks)
                received, total, since, had = now.received_size, now.total_size, now.started, now.had
            else:
                received = total = sum(t.total_size for t in s.tasks)
            to_go = sum(1 - t.received_size / (t.total_size or 1) for t in s.tasks if t.remote_path in s.big)
            done = 1 - to_go / len(s.big) if s.big else None
        took = time.monotonic() - since if since else 0
        left = (total - received) * took / (received - had) if status == S.DOWNLOADING and took > 1 and received > had else None
        return {"remote": s.remote, "status": status, "via": s.via, "received": received, "total": total,
                "done": done, "file": file, "files": files, "left_s": left and round(left), "error": s.error}
