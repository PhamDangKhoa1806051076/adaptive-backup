from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.core.db import get_db
from app.main import app


def test_health():
    r = TestClient(app).get("/health")
    assert r.status_code == 200 and r.json()["db"] == "ok"


def test_health_db_down():
    class BrokenDB:
        def execute(self, *args, **kwargs):
            raise OperationalError("select 1", {}, RuntimeError("db down"))

    def override_get_db():
        yield BrokenDB()

    app.dependency_overrides[get_db] = override_get_db
    try:
        r = TestClient(app).get("/health")
    finally:
        app.dependency_overrides.clear()

    assert r.status_code == 503
    assert r.json() == {"status": "error", "db": "down"}
