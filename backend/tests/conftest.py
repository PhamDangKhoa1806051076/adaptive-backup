import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401
from app.core.config import settings
from app.core.db import CONNECT_ARGS, Base, get_db
from app.main import app

assert settings.TEST_DATABASE_URL and settings.TEST_DATABASE_URL != settings.DATABASE_URL
# Test không chạy luồng AI nền và không gọi Ollama thật
settings.AI_WORKER = False
settings.AI_PROVIDER = "fake"
settings.AI_EMBED_PROVIDER = "fake"
settings.TUTOR_AUTO_INDEX = False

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
