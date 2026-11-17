import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401
from app.core.config import settings
from app.core.db import CONNECT_ARGS, Base, get_db
from app.main import app

assert settings.TEST_DATABASE_URL and settings.TEST_DATABASE_URL != settings.DATABASE_URL

engine = create_engine(settings.TEST_DATABASE_URL, connect_args=CONNECT_ARGS)
TestSession = sessionmaker(bind=engine, autoflush=False)


@pytest.fixture(scope="session", autouse=True)
def _schema():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield
    Base.metadata.drop_all(engine)


@pytest.fixture
def client():
    def _get_db():
        db = TestSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _get_db
    yield TestClient(app)
    app.dependency_overrides.clear()
    with engine.begin() as c:
        for t in reversed(Base.metadata.sorted_tables):
            c.execute(t.delete())


@pytest.fixture
def db():
    """Session nối thẳng vào database test; xoá sạch dữ liệu sau mỗi test."""
    session = TestSession()
    try:
        yield session
    finally:
        session.rollback()
        session.close()
        with engine.begin() as c:
            for t in reversed(Base.metadata.sorted_tables):
                c.execute(t.delete())


# Test cũ gửi time_spent_ms nhỏ (500–2400 ms) cho gọn. Tắt phát hiện đoán mò mặc định để BKT
# vẫn cập nhật như trước; test về đoán mò dùng fixture rapid_guess_on.
_RAPID_SETTINGS = {
    "RAPID_MIN_MS": 3000,
    "RAPID_FRACTION": 0.10,
    "RAPID_DEFAULT_SINGLE_MS": 4000,
    "RAPID_DEFAULT_PASSAGE_MS": 8000,
}


@pytest.fixture(autouse=True)
def _rapid_guess_off(monkeypatch):
    for name in _RAPID_SETTINGS:
        monkeypatch.setattr(settings, name, 0)


@pytest.fixture
def rapid_guess_on(monkeypatch):
    for name, value in _RAPID_SETTINGS.items():
        monkeypatch.setattr(settings, name, value)
