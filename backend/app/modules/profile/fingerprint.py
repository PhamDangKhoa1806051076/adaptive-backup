"""Dấu vân tay dữ liệu: đổi khi có dữ liệu mới đáng để AI đọc lại.

Truy vấn nhẹ, không dựng cả hồ sơ. Có ngày địa phương vì cửa sổ 7 và 30 ngày tự trôi qua mỗi ngày
dù người học không làm gì thêm.
"""

import hashlib
import json
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import (
    Attempt,
    LearnerGoal,
    LearningEvent,
    LessonProgress,
    PracticeSession,
)
from app.models.content import Course, Lesson, Unit
from app.modules.profile.builder import PROFILE_VERSION


def data_fingerprint(
    db: Session, user_id: int, course_id: int, now: datetime | None = None, *extra: object
) -> str:
    """`extra`: phần riêng của từng việc AI (bản prompt, model, phản hồi mới nhất…)."""
    now = now or datetime.now(UTC)
    mine = (PracticeSession.user_id == user_id, PracticeSession.course_id == course_id)
    goal = db.execute(
        select(LearnerGoal.target_percent, LearnerGoal.exam_date, LearnerGoal.daily_minutes).where(
            LearnerGoal.user_id == user_id, LearnerGoal.course_id == course_id
        )
    ).one_or_none()
    parts = [
        PROFILE_VERSION,
        now.astimezone(ZoneInfo(settings.APP_TIMEZONE)).date(),
        db.execute(
            select(func.count(Attempt.id), func.max(Attempt.id))
            .join(PracticeSession, PracticeSession.id == Attempt.session_id)
            .where(*mine)
        ).one(),
        db.execute(
            select(PracticeSession.end_reason, func.count())
            .where(*mine)
            .group_by(PracticeSession.end_reason)
            .order_by(PracticeSession.end_reason)
        ).all(),
        db.execute(
            select(func.count(LearningEvent.id), func.max(LearningEvent.id)).where(
                LearningEvent.user_id == user_id, LearningEvent.course_id == course_id
            )
        ).one(),
        db.execute(
            select(
                func.coalesce(func.sum(LessonProgress.watched_sec), 0),
                func.count(LessonProgress.completed_at),
            )
            .join(Lesson, Lesson.id == LessonProgress.lesson_id)
            .join(Unit, Unit.id == Lesson.unit_id)
            .where(LessonProgress.user_id == user_id, Unit.course_id == course_id)
        ).one(),
        goal,
        db.scalar(select(Course.config).where(Course.id == course_id)),
        extra,
    ]
    raw = json.dumps(_plain(parts), default=str, sort_keys=True)
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


def _plain(value: object) -> object:
    """Row của SQLAlchemy -> list để đưa vào JSON."""
    if isinstance(value, dict | str):
        return value
    if isinstance(value, list | tuple) or hasattr(value, "_mapping"):
        return [_plain(v) for v in value]
    return value
