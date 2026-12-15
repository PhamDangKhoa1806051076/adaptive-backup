"""Luồng chạy nền trong backend: lần lượt lấy việc AI đang chờ trong ai_runs và chạy.

Card đồ họa chỉ đủ cho một model nên chạy từng việc một. Nhiều tiến trình backend cùng mở thì chỉ
tiến trình giữ được khóa của Postgres chạy việc AI; các tiến trình khác đứng chờ.
"""

import logging
import threading
import time
from datetime import UTC, datetime

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.db import SessionLocal, engine
from app.models.ai import AiRun
from app.modules.ai.queue import claim_next, requeue_interrupted, worker_lock
from app.modules.ai.runner import execute

log = logging.getLogger(__name__)
POLL_SEC = 2.0
LOCK_RETRY_SEC = 10.0


def run_one(db: Session) -> AiRun | None:
    """Chạy một việc đang chờ (nếu có). Lỗi ngoài dự kiến thì ghi failed, không làm sập luồng."""
    run = claim_next(db)
    if run is None:
        return None
    run_id, started = run.id, time.monotonic()
    try:
        return execute(db, run)
    except Exception as e:  # noqa: BLE001
        log.exception("AI run %s lỗi", run_id)
        db.rollback()
        db.execute(
            update(AiRun)
            .where(AiRun.id == run_id, AiRun.status == "running")
            .values(
                status="failed",
                errors=[{"attempt": 0, "errors": [f"{type(e).__name__}: {e}"]}],
                latency_ms=round((time.monotonic() - started) * 1000),
                finished_at=datetime.now(UTC),
            )
        )
        db.commit()
        return db.get(AiRun, run_id) or run


class Worker:
    def __init__(self) -> None:
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        # Cờ dừng riêng cho mỗi lần chạy: luồng cũ chưa kịp thoát không bị đánh thức lại
        self._stop = threading.Event()
        self._thread = threading.Thread(
            target=self._loop, args=(self._stop,), name="ai-worker", daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)

    def _loop(self, stop: threading.Event) -> None:
        while not stop.is_set():
            try:
                with worker_lock(engine) as lock:
                    if lock is not None:
                        self._work(stop, lock)
            except Exception:  # noqa: BLE001
                log.exception("Luồng AI lỗi")
            stop.wait(LOCK_RETRY_SEC)

    def _work(self, stop: threading.Event, lock) -> None:
        """Chạy việc tới khi dừng hoặc mất khóa (lỗi kết nối thì thoát ra để xin lại khóa)."""
        with SessionLocal() as db:
            n = requeue_interrupted(db)
        if n:
            log.info("Xếp lại %s việc AI chạy dở", n)
        while not stop.is_set():
            lock.check()
            with SessionLocal() as db:
                ran = run_one(db)
            if ran is None:
                stop.wait(POLL_SEC)


worker = Worker()
