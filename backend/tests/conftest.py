import os
import pytest


@pytest.fixture(scope="session")
def qapp():
    os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")   # before PyQt6 creates the app
    from PyQt6.QtWidgets import QApplication
    return QApplication.instance() or QApplication([])


class FakeEngine:
    def solve(self, angles):
        return {"Hips": (1, 0, 0, 0)}


@pytest.fixture
def hub():
    from backend.hub import Hub
    return Hub(FakeEngine())
