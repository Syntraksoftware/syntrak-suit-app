"""The watch's SD card over its USB cable (hub-os main/usb_pull.c; its tools/hub_pull.py is the same talk).

We write one line, "ls <dir>" or "get <file>". Replies are lines that start with '#', so log lines in between are skipped:
ls "#E d|f <size> <name>"..., get "#FILE <size>", "#D <hex>"..., then "#END"; "#ERR <path>" when a path does not open.
Blocking: the service runs it in a thread. The port is held only while a call needs it, so a flash tool finds it free.
"""
import os
import time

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
        """Send one command, yield its '#' lines up to #END."""
        self._port.readAll()
        self._port.write((cmd + "\n").encode())
        buf, last = b"", time.monotonic()
        while time.monotonic() - last < self.silent_s:
            if not self._port.bytesAvailable() and not self._port.waitForReadyRead(200):
                continue
            last = time.monotonic()
            *lines, buf = (buf + bytes(self._port.readAll())).split(b"\n")
            for ln in lines:
                ln = ln.rstrip(b"\r")
                if ln.startswith(b"#ERR"):
                    raise FileNotFoundError(cmd)
                if ln == b"#END":
                    return
                if ln.startswith(b"#"):
                    yield ln
        raise TimeoutError("No answer over the USB cable")

    def ls(self, folder: str) -> list[tuple[str, bool, int]]:
        """[(name, is a folder, bytes)]"""
        out = []
        for ln in self._ask("ls " + folder):
            _, kind, size, name = ln.decode("utf-8", "replace").split(" ", 3)
            if not name.startswith("."):
                out.append((name, kind == "d", int(size)))
        return out

    def get(self, remote: str, local: str, progress=lambda n: None) -> None:
        """Copy one file. It gets its real name only once every byte is here."""
        part = local + ".usb"
        for _ in range(TRIES):
            want, got = None, 0
            with open(part, "wb") as f:
                try:
                    for ln in self._ask("get " + remote):
                        if ln.startswith(b"#FILE "):
                            want = int(ln[6:])
                        elif ln.startswith(b"#D "):
                            got += f.write(bytes.fromhex(ln[3:].decode()))
                            progress(got)
                except ValueError:          # a damaged line
                    want = None
            if want == got:
                os.replace(part, local)
                return
        os.remove(part)
        raise OSError(f"{os.path.basename(remote)} arrived damaged {TRIES} times")
