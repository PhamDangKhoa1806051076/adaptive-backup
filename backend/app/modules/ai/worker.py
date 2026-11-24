"""Luồng chạy nền trong backend: lần lượt lấy việc AI đang chờ trong ai_runs và chạy.

Card đồ họa chỉ đủ cho một model nên chạy từng việc một.
"""

import logging
import threading
from datetime import UTC, datetime

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.models.ai import AiRun
from app.modules.ai.queue import claim_next, requeue_interrupted
from app.modules.ai.runner import execute

log = logging.getLogger(__name__)
POLL_SEC = 2.0


def run_one(db: Session) -> AiRun | None:
    """Chạy một việc đang chờ (nếu có). Lỗi ngoài dự kiến thì ghi failed, không làm sập luồng."""
    run = claim_next(db)
    if run is None:
        return None
    try:
        return execute(db, run)
    except Exception as e:  # noqa: BLE001
        log.exception("AI run %s lỗi", run.id)
        db.rollback()
        db.execute(
            update(AiRun)
            .where(AiRun.id == run.id)
            .values(
                status="failed",
                errors=[{"attempt": 0, "errors": [f"{type(e).__name__}: {e}"]}],
                finished_at=datetime.now(UTC),
            )
        )
        db.commit()
        return run


class Worker:
    def __init__(self) -> None:
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        with SessionLocal() as db:
            n = requeue_interrupted(db)
        if n:
            log.info("Xếp lại %s việc AI chạy dở", n)
        self._thread = threading.Thread(target=self._loop, name="ai-worker", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                with SessionLocal() as db:
                    ran = run_one(db)
            except Exception:  # noqa: BLE001
                log.exception("Luồng AI lỗi")
                ran = None
            if ran is None:
                self._stop.wait(POLL_SEC)


worker = Worker()
