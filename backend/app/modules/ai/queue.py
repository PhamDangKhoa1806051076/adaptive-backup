"""Hàng đợi AI nằm ngay trong bảng ai_runs (luồng chạy nền ở worker.py).

Mỗi (người học, khóa, loại việc) có tối đa một việc đang chờ và một việc đang chạy, do hai chỉ mục
uq_ai_runs_queued, uq_ai_runs_running bảo đảm. Nộp bài khi AI đang chạy thì việc mới chờ phía sau,
không bị bỏ; nộp nhiều bài liên tiếp thì gộp thành một việc, đọc dữ liệu mới nhất lúc chạy.
"""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy import Engine, exists, func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from app.models.ai import AiRun

log = logging.getLogger(__name__)
# Khóa tư vấn của Postgres: cả hệ thống chỉ một nơi được chạy việc AI
WORKER_LOCK_KEY = 72_401_103


def enqueue(db: Session, user_id: int, course_id: int, task: str, trigger: str) -> AiRun | None:
    """Xếp một việc AI; None nếu đã có việc cùng loại đang chờ. Người gọi tự commit.

    Dữ liệu cần phân tích phải được commit TRƯỚC khi gọi: nếu đã có việc chờ, việc đó có thể được
    nhận và đọc dữ liệu ngay, trước khi transaction của người gọi kịp commit.
    """
    run_id = db.scalar(
        insert(AiRun)
        .values(user_id=user_id, course_id=course_id, task=task, trigger=trigger, status="queued")
        .on_conflict_do_nothing(
            index_elements=["user_id", "course_id", "task"],
            index_where=text("status = 'queued'"),
        )
        .returning(AiRun.id)
    )
    return None if run_id is None else db.get(AiRun, run_id)


def enqueue_safely(
    db: Session,
    user_id: int,
    course_ids: set[int],
    trigger: str,
    tasks: tuple[str, ...] = ("behavior",),
) -> None:
    """Xếp việc phân tích AI sau khi dữ liệu đã commit; lỗi thì chỉ ghi log.

    Dùng trong luồng học: AI hỏng không được làm hỏng việc nộp bài.
    """
    try:
        for course_id in course_ids:
            for task in tasks:
                enqueue(db, user_id, course_id, task, trigger)
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
        log.exception("Không xếp được việc AI cho người học %s", user_id)


def claim_next(db: Session, now: datetime | None = None) -> AiRun | None:
    """Lấy việc chờ lâu nhất (mà cùng loại không có việc đang chạy) và đánh dấu đang chạy."""
    running = aliased(AiRun)
    run = db.scalar(
        select(AiRun)
        .where(
            AiRun.status == "queued",
            ~exists().where(
                running.status == "running",
                running.user_id == AiRun.user_id,
                running.course_id == AiRun.course_id,
                running.task == AiRun.task,
            ),
        )
        .order_by(AiRun.id)
        .limit(1)
        .with_for_update(skip_locked=True, of=AiRun)
    )
    if run is None:
        db.rollback()
        return None
    run.status = "running"
    run.started_at = now or datetime.now(UTC)
    try:
        db.commit()
    except IntegrityError:  # nơi khác vừa nhận việc cùng loại
        db.rollback()
        return None
    return run


def requeue_interrupted(db: Session) -> int:
    """Việc chạy dở khi backend tắt: xếp lại từ đầu, hoặc bỏ nếu đã có việc cùng loại chờ sẵn."""
    waiting = aliased(AiRun)
    db.execute(
        update(AiRun)
        .where(
            AiRun.status == "running",
            exists().where(
                waiting.status == "queued",
                waiting.user_id == AiRun.user_id,
                waiting.course_id == AiRun.course_id,
                waiting.task == AiRun.task,
            ),
        )
        .values(
            status="failed",
            finished_at=func.now(),
            errors=[{"attempt": 0, "errors": ["Bị ngắt giữa chừng, đã có lần chạy sau thay thế"]}],
        )
        .execution_options(synchronize_session=False)
    )
    n = db.execute(
        update(AiRun)
        .where(AiRun.status == "running")
        .values(status="queued", started_at=None)
        .execution_options(synchronize_session=False)
    ).rowcount
    db.commit()
    return n


@contextmanager
def worker_lock(engine: Engine) -> Iterator["WorkerLock | None"]:
    """Giữ quyền chạy việc AI trong khối with; None nếu nơi khác (tiến trình khác) đang giữ."""
    conn = engine.connect().execution_options(isolation_level="AUTOCOMMIT")
    conn.detach()  # kết nối riêng: đóng là Postgres nhả khóa, không trả về pool
    try:
        got = conn.scalar(text("SELECT pg_try_advisory_lock(:k)"), {"k": WORKER_LOCK_KEY})
        yield WorkerLock(conn) if got else None
    finally:
        conn.close()


class WorkerLock:
    def __init__(self, conn) -> None:
        self._conn = conn

    def check(self) -> None:
        """Ném lỗi nếu kết nối giữ khóa đã đứt (Postgres khởi động lại…)."""
        self._conn.execute(text("SELECT 1"))
