"""The watch's SD card over its USB cable (hub-os main/usb_pull.c; its tools/hub_pull.py is the same talk).

We write one line, "ls <dir>" or "get <file>". Replies are lines that start with '#', so log lines in between are skipped:
ls "#E d|f <size> <name>"..., "#END"; get "#BIN <size>", the bytes, "#END <crc32>" (hub-os 9db569c and older: "#FILE <size>",
"#D <hex>"..., "#END"); "#ERR <path>" when a path does not open, "#ERR busy" while the watch records.
Blocking: the service runs it in a thread. The port is held only while a call needs it, so a flash tool finds it free.
"""
import os
import time
import zlib

from PyQt6.QtSerialPort import QSerialPort, QSerialPortInfo

ESPRESSIF = 0x303A              # a pod on a cable looks the same: only an answer to "ls" says it is the watch
SILENT_S = 5.0
TRIES = 3                       # a damaged line: ask for the file again


def find_port() -> str | None:
    return next((p.systemLocation() for p in QSerialPortInfo.availablePorts()
                 if p.vendorIdentifier() == ESPRESSIF and "/tty." not in p.systemLocation()), None)


class UsbCard:
    def __init__(self, location: str, silent_s: float = SILENT_S):
        self.location, self.silent_s = location, silent_s

    def __enter__(self):
        self._port = QSerialPort()
        self._port.setPortName(self.location)
        if not self._port.open(QSerialPort.OpenModeFlag.ReadWrite):
            raise OSError(f"The USB cable is busy or gone ({self._port.errorString()})")
        return self

    def __exit__(self, *_):
        self._port.close()

    def _ask(self, cmd: str):
        self._port.readAll()
        self._buf = b""
        self._port.write((cmd + "\n").encode())

    def _more(self):
        """Wait for bytes."""
        end = time.monotonic() + self.silent_s
        while time.monotonic() < end:
            if self._port.bytesAvailable() or self._port.waitForReadyRead(200):
                self._buf += bytes(self._port.readAll())
                return
        raise TimeoutError("No answer over the USB cable")

    def _line(self) -> bytes:
        """The next line that starts with '#'."""
        while True:
            while b"\n" not in self._buf:
                self._more()
            ln, self._buf = self._buf.split(b"\n", 1)
            ln = ln.rstrip(b"\r")
            if ln == b"#ERR busy":
                raise OSError("The watch is recording or closing a file. Try again once it has stopped")
            if ln.startswith(b"#ERR"):
                raise FileNotFoundError("The file is no longer on the card")
            if ln.startswith(b"#"):
                return ln

    def ls(self, folder: str) -> list[tuple[str, bool, int]]:
        """[(name, is a folder, bytes)]"""
        self._ask("ls " + folder)
        out = []
        for ln in iter(self._line, b"#END"):
            _, kind, size, name = ln.decode("utf-8", "replace").split(" ", 3)
            if not name.startswith("."):
                out.append((name, kind == "d", int(size)))
        return out

    def _receive(self, f, progress) -> bool:
        """The reply to "get" into f; False when it arrived damaged."""
        kind, size = self._line().split()
        want, got, crc = int(size), 0, 0
        if kind == b"#BIN":
            while got < want:
                if not self._buf:
                    self._more()
                part, self._buf = self._buf[:want - got], self._buf[want - got:]
                got += f.write(part)
                crc = zlib.crc32(part, crc)
                progress(got)
            return self._line() == b"#END %08x" % crc
        try:                                # hub-os 9db569c and older: hex lines
            for ln in iter(self._line, b"#END"):
                got += f.write(bytes.fromhex(ln[3:].decode()))
                progress(got)
        except ValueError:
            return False
        return got == want

    def get(self, remote: str, local: str, progress=lambda n: None) -> None:
        """Copy one file. It gets its real name only once every byte is here."""
        part = local + ".usb"
        for _ in range(TRIES):
            self._ask("get " + remote)
            with open(part, "wb") as f:
                whole = self._receive(f, progress)
            if whole:
                os.replace(part, local)
                return
        os.remove(part)
        raise OSError(f"{os.path.basename(remote)} arrived damaged {TRIES} times")
