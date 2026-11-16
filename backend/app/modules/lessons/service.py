from collections import defaultdict

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session, joinedload

from app.models.content import Skill, Subject
from app.models.learning import (
    CompletedVia,
    LearningEvent,
    LearningEventType,
    Lesson,
    LessonProgress,
    SkillPrerequisite,
)
from app.modules.lessons.schemas import (
    LessonDetailOut,
    LessonProgressIn,
    LessonProgressOut,
    LessonProgressRecordOut,
    LessonStatus,
    LessonSummaryOut,
    LessonVideoOut,
    SkillLessonsOut,
    SkillRefOut,
)

# Luật +30 giây chỉ chặn việc tua trên trình phát, không chặn request giả gửi nối tiếp.
WATCH_FORWARD_TOLERANCE_SEC = 30
COMPLETE_PERCENT = 80


class LessonError(Exception):
    """Base error for lesson domain operations."""


class NotFoundError(LessonError):
    """Requested subject or lesson does not exist or is inactive."""


class BadRequestError(LessonError):
    """Request cannot be applied to the target lesson."""


def _to_progress_out(progress: LessonProgress | None) -> LessonProgressOut:
    """Serialize LessonProgress (or None) into LessonProgressOut without mutating DB."""
    if progress is None:
        return LessonProgressOut(
            status="not_started",
            watched_sec=0,
            last_position_sec=0,
            completed_at=None,
            completed_via=None,
        )
    status: LessonStatus = "completed" if progress.completed_at is not None else "in_progress"
    return LessonProgressOut(
        status=status,
        watched_sec=progress.watched_sec,
        last_position_sec=progress.last_position_sec,
        completed_at=progress.completed_at,
        completed_via=progress.completed_via,
    )


def _has_video(lesson: Lesson) -> bool:
    """Return True if all embedded video metadata columns are populated."""
    return (
        lesson.video_provider is not None
        and lesson.video_id is not None
        and lesson.video_source is not None
        and lesson.duration_sec is not None
    )


def _to_video_out(lesson: Lesson) -> LessonVideoOut | None:
    """Build LessonVideoOut when the lesson has an embedded video."""
    if not _has_video(lesson):
        return None
    assert (
        lesson.video_provider is not None
        and lesson.video_id is not None
        and lesson.video_source is not None
        and lesson.duration_sec is not None
    )
    return LessonVideoOut(
        provider=lesson.video_provider,
        id=lesson.video_id,
        source=lesson.video_source,
        duration_sec=lesson.duration_sec,
    )


def _load_active_lesson(db: Session, lesson_id: int) -> Lesson:
    """Load an active lesson by id or raise NotFoundError."""
    lesson = db.scalar(select(Lesson).where(Lesson.id == lesson_id, Lesson.is_active.is_(True)))
    if lesson is None:
        raise NotFoundError("Không tìm thấy bài giảng")
    return lesson


def _get_or_create_progress_for_update(
    db: Session,
    user_id: int,
    lesson_id: int,
) -> LessonProgress:
    """Idempotently create LessonProgress if missing and lock the row FOR UPDATE."""
    db.execute(
        pg_insert(LessonProgress)
        .values(user_id=user_id, lesson_id=lesson_id)
        .on_conflict_do_nothing(index_elements=["user_id", "lesson_id"])
    )
    return db.scalars(
        select(LessonProgress)
        .where(LessonProgress.user_id == user_id, LessonProgress.lesson_id == lesson_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()


def _mark_completed(
    db: Session,
    progress: LessonProgress,
    via: CompletedVia,
    position_sec: int | None = None,
) -> None:
    """Mark lesson progress completed and append a COMPLETE learning event."""
    progress.completed_at = func.now()
    progress.completed_via = via
    db.add(
        LearningEvent(
            user_id=progress.user_id,
            lesson_id=progress.lesson_id,
            type=LearningEventType.COMPLETE,
            position_sec=position_sec,
        )
    )


def list_lessons(db: Session, user_id: int, subject_id: int) -> list[SkillLessonsOut]:
    """Return active lessons grouped by skill for a subject, with learner progress."""
    if db.get(Subject, subject_id) is None:
        raise NotFoundError("Không tìm thấy môn học")

    skills = list(
        db.scalars(select(Skill).where(Skill.subject_id == subject_id).order_by(Skill.id))
    )
    if not skills:
        return []

    skill_ids = [s.id for s in skills]
    lessons = list(
        db.scalars(
            select(Lesson)
            .where(Lesson.skill_id.in_(skill_ids), Lesson.is_active.is_(True))
            .order_by(Lesson.skill_id, Lesson.position, Lesson.id)
        )
    )
    if not lessons:
        return []

    lesson_ids = [lesson.id for lesson in lessons]
    progress_rows = db.scalars(
        select(LessonProgress).where(
            LessonProgress.user_id == user_id,
            LessonProgress.lesson_id.in_(lesson_ids),
        )
    )
    progress_by_lesson_id = {p.lesson_id: p for p in progress_rows}

    prereq_rows = db.scalars(
        select(SkillPrerequisite)
        .where(SkillPrerequisite.skill_id.in_(skill_ids))
        .order_by(SkillPrerequisite.skill_id, SkillPrerequisite.prerequisite_id)
    )
    prereqs_by_skill_id: dict[int, list[int]] = defaultdict(list)
    for prereq in prereq_rows:
        prereqs_by_skill_id[prereq.skill_id].append(prereq.prerequisite_id)

    lessons_by_skill_id: dict[int, list[Lesson]] = defaultdict(list)
    for lesson in lessons:
        lessons_by_skill_id[lesson.skill_id].append(lesson)

    results: list[SkillLessonsOut] = []
    for skill in skills:
        skill_lessons = lessons_by_skill_id.get(skill.id)
        if not skill_lessons:
            continue
        results.append(
            SkillLessonsOut(
                skill=SkillRefOut.model_validate(skill),
                prerequisite_skill_ids=prereqs_by_skill_id.get(skill.id, []),
                lessons=[
                    LessonSummaryOut(
                        id=lesson.id,
                        code=lesson.code,
                        title=lesson.title,
                        position=lesson.position,
                        has_video=_has_video(lesson),
                        duration_sec=lesson.duration_sec,
                        progress=_to_progress_out(progress_by_lesson_id.get(lesson.id)),
                    )
                    for lesson in skill_lessons
                ],
            )
        )
    return results


def get_lesson(db: Session, user_id: int, lesson_id: int) -> LessonDetailOut:
    """Return full detail for an active lesson with prerequisites and learner progress."""
    lesson = db.scalar(
        select(Lesson)
        .where(Lesson.id == lesson_id, Lesson.is_active.is_(True))
        .options(joinedload(Lesson.skill))
    )
    if lesson is None:
        raise NotFoundError("Không tìm thấy bài giảng")

    prereq_skills = list(
        db.scalars(
            select(Skill)
            .join(SkillPrerequisite, SkillPrerequisite.prerequisite_id == Skill.id)
            .where(SkillPrerequisite.skill_id == lesson.skill_id)
            .order_by(Skill.id)
        )
    )
    progress = db.scalar(
        select(LessonProgress).where(
            LessonProgress.user_id == user_id,
            LessonProgress.lesson_id == lesson.id,
        )
    )

    return LessonDetailOut(
        id=lesson.id,
        code=lesson.code,
        title=lesson.title,
        position=lesson.position,
        body=lesson.body,
        skill=SkillRefOut.model_validate(lesson.skill),
        prerequisites=[SkillRefOut.model_validate(skill) for skill in prereq_skills],
        video=_to_video_out(lesson),
        progress=_to_progress_out(progress),
    )


def open_lesson(db: Session, user_id: int, lesson_id: int) -> LessonProgressOut:
    """Record opening an active lesson, creating LessonProgress if absent."""
    lesson = _load_active_lesson(db, lesson_id)
    try:
        progress = _get_or_create_progress_for_update(db, user_id, lesson.id)
        db.add(
            LearningEvent(
                user_id=user_id,
                lesson_id=lesson.id,
                type=LearningEventType.OPEN,
                position_sec=None,
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(progress)
    return _to_progress_out(progress)


def complete_lesson(db: Session, user_id: int, lesson_id: int) -> LessonProgressOut:
    """Manually mark an active lesson as completed (idempotent)."""
    lesson = _load_active_lesson(db, lesson_id)
    try:
        progress = _get_or_create_progress_for_update(db, user_id, lesson.id)
        if progress.completed_at is None:
            _mark_completed(db, progress, CompletedVia.MANUAL)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(progress)
    return _to_progress_out(progress)


def record_progress(
    db: Session,
    user_id: int,
    lesson_id: int,
    data: LessonProgressIn,
) -> LessonProgressRecordOut:
    """Record video playback progress and mark completed once 80% watched."""
    lesson = _load_active_lesson(db, lesson_id)
    if not _has_video(lesson):
        raise BadRequestError("Bài giảng này không có video")
    assert lesson.duration_sec is not None
    duration_sec = lesson.duration_sec

    try:
        progress = _get_or_create_progress_for_update(db, user_id, lesson.id)
        pos = min(data.position_sec, duration_sec)
        progress.last_position_sec = pos
        if pos <= progress.watched_sec + WATCH_FORWARD_TOLERANCE_SEC:
            progress.watched_sec = max(progress.watched_sec, pos)

        if data.event != "heartbeat":
            db.add(
                LearningEvent(
                    user_id=user_id,
                    lesson_id=lesson.id,
                    type=LearningEventType(data.event),
                    position_sec=pos,
                )
            )

        just_completed = False
        if (
            progress.completed_at is None
            and progress.watched_sec * 100 >= duration_sec * COMPLETE_PERCENT
        ):
            _mark_completed(db, progress, CompletedVia.VIDEO, position_sec=pos)
            just_completed = True

        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(progress)
    return LessonProgressRecordOut(
        **_to_progress_out(progress).model_dump(),
        just_completed=just_completed,
    )
