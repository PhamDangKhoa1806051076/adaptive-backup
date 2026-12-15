"""Mục tiêu học và ghi hành vi trên trang bài học.

Mọi thao tác được ghi vào learning_events (chỉ thêm). lesson_progress là bản tóm tắt
để hiển thị nhanh: vị trí xem tiếp, phần đã xem liên tục, đã hoàn thành chưa.
"""

from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.activity import LearnerGoal, LearningEvent, LessonProgress
from app.models.content import Lesson, Unit
from app.models.user import User
from app.modules.enrollment import ensure_learning, published_course
from app.modules.learning.schemas import GoalIn, LessonEventIn, LessonProgressOut

# Thời điểm phía người học được tin nếu lệch không quá mức này
CLIENT_CLOCK_WINDOW = timedelta(minutes=15)
# Phần đã xem chỉ tăng khi xem liên tục: nhảy xa hơn mức này (tua) thì không tính
CONTIGUOUS_SLACK_SEC = 30
# Xem tới mức này của video thì coi như hoàn thành bài
VIDEO_COMPLETE_RATIO = 0.9


def event_time(at: datetime | None, now: datetime) -> datetime:
    """Thời điểm ghi sự kiện: giờ phía người học nếu hợp lý, không thì giờ máy chủ."""
    if at is None:
        return now
    if at.tzinfo is None:
        at = at.replace(tzinfo=UTC)
    if now - CLIENT_CLOCK_WINDOW <= at <= now + timedelta(minutes=1):
        return min(at, now)
    return now


# --- Mục tiêu -----------------------------------------------------------------------------


def _goal_row(db: Session, user_id: int, course_id: int) -> LearnerGoal | None:
    return db.scalar(
        select(LearnerGoal).where(
            LearnerGoal.user_id == user_id, LearnerGoal.course_id == course_id
        )
    )


def get_goal(db: Session, user: User, course_id: int) -> LearnerGoal | None:
    published_course(db, course_id)
    return _goal_row(db, user.id, course_id)


def set_goal(db: Session, user: User, course_id: int, data: GoalIn) -> LearnerGoal:
    ensure_learning(db, user, course_id)
    goal = _goal_row(db, user.id, course_id)
    if goal is None:
        try:
            with db.begin_nested():
                goal = LearnerGoal(
                    user_id=user.id,
                    course_id=course_id,
                    target_percent=data.target_percent,
                    exam_date=data.exam_date,
                    daily_minutes=data.daily_minutes,
                )
                db.add(goal)
                db.flush()
        except IntegrityError:
            goal = _goal_row(db, user.id, course_id)
            if goal is None:
                raise
    goal.target_percent = data.target_percent
    goal.exam_date = data.exam_date
    goal.daily_minutes = data.daily_minutes
    db.commit()
    db.refresh(goal)
    return goal


# --- Bài học --------------------------------------------------------------------------------


def _active_lesson(db: Session, lesson_id: int) -> tuple[Lesson, int]:
    """Bài đang dùng trong khóa đã xuất bản, kèm course_id."""
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or lesson.status != "active":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy bài học")
    unit = db.get(Unit, lesson.unit_id)
    published_course(db, unit.course_id)
    return lesson, unit.course_id


def _progress_row(db: Session, user_id: int, lesson_id: int) -> LessonProgress | None:
    return db.scalar(
        select(LessonProgress).where(
            LessonProgress.user_id == user_id, LessonProgress.lesson_id == lesson_id
        )
    )


def _progress_out(lesson: Lesson, row: LessonProgress | None) -> LessonProgressOut:
    if row is None:
        return LessonProgressOut(lesson_id=lesson.id, duration_sec=lesson.duration_sec)
    return LessonProgressOut(
        lesson_id=lesson.id,
        watched_sec=row.watched_sec,
        last_position_sec=row.last_position_sec,
        duration_sec=lesson.duration_sec,
        completed_at=row.completed_at,
        completed_via=row.completed_via,
    )


def get_progress(db: Session, user: User, lesson_id: int) -> LessonProgressOut:
    lesson, _ = _active_lesson(db, lesson_id)
    return _progress_out(lesson, _progress_row(db, user.id, lesson_id))


def _apply(row: LessonProgress, lesson: Lesson, ev: LessonEventIn, at: datetime) -> None:
    """Cập nhật tiến độ theo một sự kiện."""
    pos = ev.position_sec
    if lesson.duration_sec is not None and pos is not None:
        pos = min(pos, lesson.duration_sec)
    if pos is not None and ev.type in ("play", "pause", "seek", "ended"):
        row.last_position_sec = pos
        # Tua thì không tính là đã xem; chỉ tăng khi vị trí nối tiếp phần đã xem
        if ev.type != "seek" and pos <= row.watched_sec + CONTIGUOUS_SLACK_SEC:
            row.watched_sec = max(row.watched_sec, pos)
    if row.completed_at is not None:
        return
    if ev.type == "complete":
        row.completed_at, row.completed_via = at, "manual"
    elif (
        ev.type == "ended"
        and lesson.duration_sec
        and row.watched_sec >= VIDEO_COMPLETE_RATIO * lesson.duration_sec
    ):
        row.completed_at, row.completed_via = at, "video"


def _get_or_create_progress(
    db: Session, user_id: int, lesson_id: int, first_opened_at: datetime
) -> LessonProgress:
    row = _progress_row(db, user_id, lesson_id)
    if row is not None:
        return row
    try:
        with db.begin_nested():
            row = LessonProgress(
                user_id=user_id,
                lesson_id=lesson_id,
                watched_sec=0,
                last_position_sec=0,
                first_opened_at=first_opened_at,
            )
            db.add(row)
            db.flush()
            return row
    except IntegrityError:
        row = _progress_row(db, user_id, lesson_id)
        if row is None:
            raise
        return row


def record_lesson_events(
    db: Session,
    user: User,
    lesson_id: int,
    events: list[LessonEventIn],
    now: datetime | None = None,
) -> LessonProgressOut:
    lesson, course_id = _active_lesson(db, lesson_id)
    ensure_learning(db, user, course_id)
    now = now or datetime.now(UTC)

    row: LessonProgress | None = None
    for ev in events:
        at = event_time(ev.at, now)
        if row is None:
            row = _get_or_create_progress(db, user.id, lesson_id, at)
        _apply(row, lesson, ev, at)
        db.add(
            LearningEvent(
                user_id=user.id,
                course_id=course_id,
                type=ev.type,
                lesson_id=lesson_id,
                position_sec=ev.position_sec,
                payload=ev.payload,
                created_at=at,
            )
        )
    db.commit()
    return _progress_out(lesson, row)
