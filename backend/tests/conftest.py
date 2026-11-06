import os
import pytest


@pytest.fixture(scope="session")
def qapp():
    os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")   # before PyQt6 creates the app
    from PyQt6.QtWidgets import QApplication
    return QApplication.instance() or QApplication([])
