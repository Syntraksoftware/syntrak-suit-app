"""Small building blocks in the Telos look: Panel (a .fig card), tags, key/value rows, big figures."""
from PyQt6.QtWidgets import QFrame, QVBoxLayout, QHBoxLayout, QLabel, QWidget, QGridLayout, QPushButton, QSizePolicy
from PyQt6.QtCore import Qt
from ui import theme

TONES = {"ok": theme.OK, "warn": theme.WARN, "bad": theme.BAD, "faint": theme.FAINT, "muted": theme.MUTED}


def restyle(w):
    """Re-apply the stylesheet after a dynamic property (tone/pri) changes."""
    w.style().unpolish(w)
    w.style().polish(w)


def label(text="", name=None, **props):
    l = QLabel(text)
    if name:
        l.setObjectName(name)
    for k, v in props.items():
        l.setProperty(k, v)
    return l


def tag(text, tone=None):
    t = label(text, tag="1")
    t.setFixedHeight(26)
    set_tone(t, tone)
    return t


def set_tone(w, tone):
    w.setProperty("tone", tone or "")
    restyle(w)


def button(text, pri=False, danger=False):
    b = QPushButton(text)
    if pri:
        b.setProperty("pri", "1")
    if danger:
        b.setProperty("danger", "1")
    b.setCursor(Qt.CursorShape.PointingHandCursor)
    return b


class Panel(QFrame):
    """Telos .fig: a small-caps head (left), an optional note (right), then the body."""
    def __init__(self, head, note=""):
        super().__init__()
        self.setObjectName("panel")
        # natural height; a panel that should fill (the log) calls grow()
        self.setSizePolicy(QSizePolicy.Policy.Preferred, QSizePolicy.Policy.Maximum)
        lay = QVBoxLayout(self)
        lay.setContentsMargins(14, 10, 14, 12)
        lay.setSpacing(6)
        row = QHBoxLayout()
        self.head = label(head.upper(), "ph")
        self.note = label(note.upper(), "pt")
        row.addWidget(self.head)
        row.addStretch()
        row.addWidget(self.note)
        lay.addLayout(row)
        self.body = QVBoxLayout()
        self.body.setSpacing(3)
        lay.addLayout(self.body, 1)

    def grow(self):
        self.setSizePolicy(QSizePolicy.Policy.Preferred, QSizePolicy.Policy.Expanding)
        return self

    def set_note(self, text):
        self.note.setText(text.upper())


class KV(QWidget):
    """Rows of `name ........ value`; set(key, text, tone) updates one."""
    def __init__(self, keys):
        super().__init__()
        g = QGridLayout(self)
        g.setContentsMargins(0, 0, 0, 0)
        g.setVerticalSpacing(3)
        self.vals = {}
        for i, k in enumerate(keys):
            g.addWidget(label(k, "k"), i, 0)
            v = label("·", "v")
            v.setAlignment(Qt.AlignmentFlag.AlignRight)
            g.addWidget(v, i, 1)
            self.vals[k] = v

    def set(self, key, text, tone=None):
        v = self.vals[key]
        v.setText(text)
        v.setStyleSheet(f"color: {TONES[tone]};" if tone else "")


class Big(QWidget):
    """A figure tile: a small label over a large number."""
    def __init__(self, title):
        super().__init__()
        lay = QVBoxLayout(self)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(0)
        lay.addWidget(label(title.upper(), "bigl"))
        self.val = label("·", "big")
        lay.addWidget(self.val)

    def set(self, text, tone=None):
        self.val.setText(text)
        self.val.setStyleSheet(f"color: {TONES[tone]};" if tone else "")

