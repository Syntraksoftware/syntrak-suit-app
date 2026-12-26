"""The log on disk: one text file per run of the backend, so a test can be looked up after the app is closed.

A line is "2026-12-26 13:01:53 [suit] Connected to the suit", written as it arrives. The file starts with the first line,
so a run that logged nothing leaves none. Nothing is ever deleted. What was going on at that moment (hub.py _detail)
follows the line after a tab, as JSON.
"""
import json
import re
import time
from pathlib import Path

NAME = "%Y-%m-%d_%H%M%S.txt"
LINE = re.compile(r"(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) \[(\w+)\] (.*)")
SHOWN = 2000            # rows sent to the app at once, as its live log keeps


class Logbook:
    def __init__(self, folder):
        self.dir = Path(folder)
        self.name = None            # this run's file, once it has a line
        self._file = None

    def write(self, source: str, line: str, detail: dict | None = None) -> None:
        if self._file is None:
            self.dir.mkdir(parents=True, exist_ok=True)
            name = time.strftime(NAME)
            self._file = open(self.dir / name, "a", encoding="utf-8", buffering=1)      # each line reaches the disk file at once
            self.name = name
        line = " ".join(line.splitlines()).replace("\t", " ")
        self._file.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} [{source}] {line}"
                         + (f"\t{json.dumps(detail)}" if detail else "") + "\n")

    def sessions(self) -> dict:
        """Newest first; end = the last line's time, ms."""
        files = sorted(self.dir.glob("*.txt"), reverse=True)
        return {"type": "log_sessions", "dir": str(self.dir), "current": self.name,
                "items": [{"name": f.name, "end": int(f.stat().st_mtime * 1000)} for f in files]}

    def read(self, name: str, source: str = "all", q: str = "") -> dict:
        """The newest SHOWN rows that match, repeats folded as in the live log; the counts are of the whole session."""
        path = self.dir / name
        if path not in self.dir.glob("*.txt"):          # only our own files: never a path out of the folder
            raise ValueError(name)
        rows, count, found, q = [], {}, 0, q.lower()
        # ponytail: reads the whole file on the event loop; a thread if a session ever reaches tens of MB
        for m in map(LINE.fullmatch, path.read_text(encoding="utf-8", errors="replace").splitlines()):
            if not m:
                continue
            at, src, line = m.groups()
            line, _, detail = line.partition("\t")
            count[src] = count.get(src, 0) + 1
            if (src == "debug" if source == "all" else src != source) or q not in line.lower():
                continue
            found += 1
            if rows and rows[-1]["source"] == src and rows[-1]["line"] == line:
                rows[-1].update(at=at, n=rows[-1]["n"] + 1, detail=detail)
            else:
                rows.append({"at": at, "source": src, "line": line, "n": 1, "first": at, "detail": detail})
        shown = rows[-SHOWN:]
        for r in shown:
            for k in ("at", "first"):
                r[k] = int(time.mktime(time.strptime(r[k], "%Y-%m-%d %H:%M:%S")) * 1000)
            try:
                r["detail"] = json.loads(r["detail"] or "null")
            except ValueError:                          # a line cut short when the app was killed
                r["detail"] = None
        return {"type": "log_history", "name": name, "source": source, "q": q, "lines": shown, "cut": len(rows) - len(shown),
                "total": sum(count.values()), "errors": count.get("warn", 0), "firmware": count.get("firmware", 0)}
