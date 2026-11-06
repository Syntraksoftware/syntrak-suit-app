"""SyntrakView look: the Telos ui.css tokens (Syntrak brand, Inter Tight) as one Qt stylesheet.
Colour carries meaning only in data; chrome stays neutral. Change a colour here, nowhere else."""
import os
from PyQt6.QtGui import QFontDatabase, QFont

HERE = os.path.dirname(os.path.abspath(__file__))
LOGO = os.path.join(HERE, "assets", "syntrak-horizontal.png")

# Telos src/ui.css :root
BG, PANEL, SUNKEN = "#f7f6f7", "#ffffff", "#f1f2f6"
LINE, LINE_STRONG = "rgba(19,24,64,20)", "rgba(19,24,64,41)"   # 0.08 / 0.16 alpha
TEXT, MUTED, FAINT, INK = "#131840", "#5b6078", "#9a9eb0", "#131840"
EST, DEV, FLAT = "#2673f2", "#fa8c1a", "#b3b8c2"
OK, WARN, BAD = "#15803d", "#b45309", "#b91c1c"
SEL = "#f3f6fd"
FONT = "Inter Tight"


def load_fonts():
    """Bundled Inter Tight (Telos ships the same files); falls back to the system face."""
    for w in (400, 500, 600, 700):
        QFontDatabase.addApplicationFont(os.path.join(HERE, "fonts", f"inter-tight-latin-{w}-normal.woff2"))
    f = QFont(FONT)
    f.setPixelSize(13)
    return f


QSS = f"""
QWidget {{ background: {BG}; color: {TEXT}; font-family: "{FONT}"; font-size: 13px; }}
QToolTip {{ background: {PANEL}; color: {TEXT}; border: 1px solid {LINE_STRONG}; padding: 4px 6px; }}

/* rail */
#rail {{ background: {PANEL}; border-right: 1px solid {LINE}; }}
#rail QPushButton {{ text-align: left; padding: 0 10px; min-height: 32px; border: 0; border-radius: 7px;
    background: transparent; color: {MUTED}; font-size: 13px; }}
#rail QPushButton:hover {{ background: {SUNKEN}; color: {TEXT}; }}
#rail QPushButton:checked {{ background: {INK}; color: #fff; }}
#rail QPushButton:disabled {{ color: {FAINT}; }}
#rail QLabel {{ background: transparent; }}
#rail QLabel#rh {{ color: {FAINT}; font-size: 10px; font-weight: 600; padding: 14px 10px 5px; background: transparent; }}

/* topbar + sub-bar */
#topbar, #subbar {{ background: {PANEL}; border-bottom: 1px solid {LINE}; }}
#crumb {{ color: {MUTED}; background: transparent; }}
#topbar QLabel, #subbar QLabel {{ background: transparent; }}
#chip {{ border: 1px solid {LINE_STRONG}; border-radius: 11px; padding: 3px 10px; color: {MUTED}; background: {PANEL}; font-size: 12px; }}
#chip:hover {{ color: {TEXT}; }}
QLabel[tag="1"] {{ border: 1px solid {LINE_STRONG}; border-radius: 6px; padding: 3px 9px; color: {MUTED}; font-size: 12px; background: transparent; }}
QLabel[tag="1"][tone="warn"] {{ color: {WARN}; border-color: {WARN}; font-weight: 600; }}
QLabel[tag="1"][tone="ok"] {{ color: {OK}; border-color: {OK}; font-weight: 600; }}
QLabel[tag="1"][tone="bad"] {{ color: {BAD}; border-color: {BAD}; font-weight: 600; }}

/* buttons */
QPushButton {{ background: {PANEL}; color: {TEXT}; border: 1px solid {LINE_STRONG}; border-radius: 7px; padding: 6px 12px; font-size: 12px; }}
QPushButton:hover {{ background: {SUNKEN}; }}
QPushButton:disabled {{ color: {FAINT}; border-color: {LINE}; }}
QPushButton[pri="1"] {{ background: {INK}; color: #fff; border-color: {INK}; }}
QPushButton[pri="1"]:hover {{ background: #2c4286; }}
QPushButton[pri="1"]:disabled {{ background: {FLAT}; border-color: {FLAT}; }}
QPushButton[danger="1"] {{ color: {BAD}; }}

/* panels (Telos .fig) */
QFrame#panel {{ background: {PANEL}; border: 1px solid {LINE}; border-radius: 10px; }}
QFrame#panel QLabel, QFrame#panel QCheckBox, QFrame#panel QWidget#plain {{ background: transparent; }}
QLabel#ph {{ color: {MUTED}; font-size: 10px; font-weight: 600; }}
QLabel#pt {{ color: {FAINT}; font-size: 10px; font-weight: 600; }}
QLabel#k {{ color: {MUTED}; font-size: 12px; }}
QLabel#v {{ font-size: 12px; font-weight: 500; }}
QLabel#big {{ font-size: 24px; font-weight: 600; }}
QLabel#bigl {{ color: {MUTED}; font-size: 10px; font-weight: 600; }}
QLabel#hint {{ color: {FAINT}; font-size: 11px; }}
#stage {{ background: {SUNKEN}; border: 1px solid {LINE}; border-radius: 10px; }}

/* lists, trees, text */
QListWidget, QTreeWidget, QPlainTextEdit, QTextEdit {{ background: {PANEL}; border: 1px solid {LINE}; border-radius: 8px; outline: none; }}
QListWidget::item, QTreeWidget::item {{ padding: 5px 6px; border-radius: 5px; color: {TEXT}; }}
QListWidget::item:hover, QTreeWidget::item:hover {{ background: {SUNKEN}; }}
QListWidget::item:selected, QTreeWidget::item:selected {{ background: {SEL}; color: {TEXT}; font-weight: 600; }}
QHeaderView::section {{ background: {PANEL}; color: {MUTED}; border: 0; border-bottom: 1px solid {LINE}; padding: 6px; font-size: 11px; font-weight: 600; }}
QPlainTextEdit#log {{ border: 0; color: {MUTED}; font-size: 11px; }}
QComboBox {{ background: {PANEL}; border: 1px solid {LINE_STRONG}; border-radius: 7px; padding: 4px 8px; }}
QCheckBox {{ color: {MUTED}; font-size: 12px; background: transparent; }}
QProgressBar {{ background: {SUNKEN}; border: 0; border-radius: 3px; height: 6px; text-align: center; font-size: 10px; color: {MUTED}; }}
QProgressBar::chunk {{ background: {INK}; border-radius: 3px; }}
QSlider::groove:horizontal {{ height: 4px; background: {SUNKEN}; border-radius: 2px; }}
QSlider::sub-page:horizontal {{ background: {INK}; border-radius: 2px; }}
QSlider::handle:horizontal {{ width: 12px; height: 12px; margin: -4px 0; border-radius: 6px; background: {INK}; }}
QSplitter::handle {{ background: transparent; }}
QScrollBar:vertical {{ background: transparent; width: 8px; }}
QScrollBar::handle:vertical {{ background: {LINE_STRONG}; border-radius: 4px; min-height: 24px; }}
QScrollBar::add-line, QScrollBar::sub-line {{ height: 0; width: 0; }}
QScrollBar:horizontal {{ background: transparent; height: 8px; }}
QScrollBar::handle:horizontal {{ background: {LINE_STRONG}; border-radius: 4px; min-width: 24px; }}
"""
