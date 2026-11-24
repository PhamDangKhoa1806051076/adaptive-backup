"""Hàng đợi AI nằm ngay trong bảng ai_runs (luồng chạy nền ở worker.py).

Mỗi người học, mỗi khóa, mỗi loại việc chỉ có tối đa một việc đang chờ (ràng buộc
uq_ai_runs_pending): nộp nhiều bài liên tiếp thì chỉ phân tích một lần, với dữ liệu mới nhất.
"""

from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.ai import AiRun


def enqueue(db: Session, user_id: int, course_id: int, task: str, trigger: str) -> AiRun | None:
    """Xếp một việc AI; None nếu đã có việc cùng loại đang chờ. Người gọi tự commit."""
    run = AiRun(user_id=user_id, course_id=course_id, task=task, trigger=trigger)
    try:
        with db.begin_nested():
            db.add(run)
    except IntegrityError:
        return None
    return run


def claim_next(db: Session, now: datetime | None = None) -> AiRun | None:
    """Lấy việc chờ lâu nhất và đánh dấu đang chạy."""
    run = db.scalar(
        select(AiRun)
        .where(AiRun.status == "queued")
        .order_by(AiRun.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if run is None:
        db.rollback()
        return None
    run.status = "running"
    run.started_at = now or datetime.now(UTC)
    db.commit()
    return run


def requeue_interrupted(db: Session) -> int:
    """Việc đang chạy dở khi backend tắt thì xếp lại từ đầu."""
    n = db.execute(
        update(AiRun).where(AiRun.status == "running").values(status="queued", started_at=None)
    ).rowcount
    db.commit()
    return n
