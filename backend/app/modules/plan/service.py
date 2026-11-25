"""Đọc lộ trình hiện tại cho màn hình, xin lập lại, ghi phản hồi của người học trên từng việc."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import LessonProgress
from app.models.ai import AiRun, PlanItem
from app.models.content import Lesson, Skill, Unit
from app.modules.ai.plan import plan_fingerprint
from app.modules.ai.queue import enqueue
from app.modules.ai.schemas import RefreshOut
from app.modules.plan.items import current_plan, own_item
from app.modules.plan.schemas import (
    LessonStateOut,
    PlanDayOut,
    PlanGoalOut,
    PlanItemFeedbackIn,
    PlanItemFeedbackOut,
    PlanItemOut,
    PlanOut,
)

TASK = "plan"
PENDING = ("queued", "running")
FINISHED = ("ok", "fixed", "fallback", "failed")


def _latest_run(db: Session, user_id: int, course_id: int, statuses) -> AiRun | None:
    return db.scalar(
        select(AiRun)
        .where(
            AiRun.user_id == user_id,
            AiRun.course_id == course_id,
            AiRun.task == TASK,
            AiRun.status.in_(statuses),
        )
        .order_by(AiRun.id.desc())
        .limit(1)
    )


def _flags(db: Session, user_id: int, course_id: int) -> dict[str, bool]:
    last = _latest_run(db, user_id, course_id, FINISHED)
    return {
        "pending": _latest_run(db, user_id, course_id, PENDING) is not None,
        "last_failed": last is not None and last.status == "failed",
    }


def _completed(db: Session, user_id: int, lesson_ids: list[int]) -> set[int]:
    return set(
        db.scalars(
            select(LessonProgress.lesson_id).where(
                LessonProgress.user_id == user_id,
                LessonProgress.lesson_id.in_(lesson_ids),
                LessonProgress.completed_at.is_not(None),
            )
        ).all()
    )


def _item_out(item: PlanItem, lessons: dict, skills: dict, completed: set[int]) -> PlanItemOut:
    lesson = lessons.get(item.lesson_id)
    skill = skills.get(item.skill_id)
    state = item.status
    # Học xong bài trên trang bài học thì việc "học bài mới" tự tính là xong
    if state == "todo" and item.kind == "new_lesson" and item.lesson_id in completed:
        state = "done"
    return PlanItemOut(
        id=item.id,
        day=item.day,
        position=item.position,
        kind=item.kind,
        lesson_id=item.lesson_id,
        lesson_title=lesson.title if lesson else None,
        skill_id=item.skill_id,
        skill_name=skill.name if skill else None,
        difficulty=item.difficulty,
        minutes=item.minutes,
        reason=item.reason,
        status=state,
    )


def plan_view(db: Session, user_id: int, course_id: int, now: datetime | None = None) -> PlanOut:
    now = now or datetime.now(UTC)
    today = now.astimezone(ZoneInfo(settings.APP_TIMEZONE)).date()
    flags = _flags(db, user_id, course_id)
    plan = current_plan(db, user_id, course_id)
    if plan is None:
        return PlanOut(state="none", **flags)
    run = db.get(AiRun, plan.run_id)
    result = (run.output or {}).get("result") or {} if run else {}
    goal = (run.input or {}).get("goal") if run else None

    lesson_rows = db.execute(
        select(Lesson, Unit)
        .join(Unit, Unit.id == Lesson.unit_id)
        .where(Unit.course_id == course_id)
    ).all()
    lessons = {lesson.id: lesson for lesson, _ in lesson_rows}
    units = {lesson.id: unit.title for lesson, unit in lesson_rows}
    skills = {s.id: s for s in db.scalars(select(Skill).where(Skill.course_id == course_id))}
    completed = _completed(db, user_id, list(lessons))

    states = []
    for x in plan.lesson_states:
        lesson = lessons.get(x.get("lesson_id"))
        if lesson is None:  # bài đã bị xóa khỏi khóa
            continue
        states.append(
            LessonStateOut(
                lesson_id=lesson.id,
                code=lesson.code,
                title=lesson.title,
                unit=units.get(lesson.id),
                minutes=lesson.est_minutes,
                status=x["status"],
                reason=x["reason"],
                done=lesson.id in completed,
            )
        )

    items = db.scalars(
        select(PlanItem)
        .where(PlanItem.plan_id == plan.id, PlanItem.day >= today)
        .order_by(PlanItem.day, PlanItem.position)
    ).all()
    days: dict = {}
    for item in items:
        days.setdefault(item.day, []).append(_item_out(item, lessons, skills, completed))
    return PlanOut(
        state="ready",
        version=plan.version,
        source="fallback" if run is not None and run.status == "fallback" else "ai",
        on_track=plan.on_track,
        summary=plan.summary,
        goal=PlanGoalOut(**goal) if goal else None,
        lessons=states,
        days=[
            PlanDayOut(day=d, minutes=sum(i.minutes for i in xs), items=xs)
            for d, xs in sorted(days.items())
        ],
        generated_at=run.finished_at if run and run.finished_at else plan.created_at,
        model=run.model if run else None,
        adjusted=result.get("adjusted", []),
        **flags,
    )


def request_plan_refresh(
    db: Session, user_id: int, course_id: int, trigger: str = "user_click", now=None
) -> RefreshOut:
    """Xin lập lại lộ trình; bỏ qua khi đang chờ hoặc dữ liệu chưa đổi kể từ lần AI lập được."""
    if _latest_run(db, user_id, course_id, PENDING) is not None:
        return RefreshOut(queued=False, reason="already_pending")
    last = _latest_run(db, user_id, course_id, FINISHED)
    # Lần trước do code lập (AI lỗi) thì luôn cho thử lại
    if last is not None and last.status in ("ok", "fixed") and trigger == "user_click":
        if (last.input or {}).get("_fingerprint") == plan_fingerprint(db, user_id, course_id, now):
            return RefreshOut(queued=False, reason="up_to_date")
    run = enqueue(db, user_id, course_id, TASK, trigger)
    db.commit()
    if run is None:
        return RefreshOut(queued=False, reason="already_pending")
    return RefreshOut(queued=True, reason="queued")


def item_feedback(
    db: Session, user_id: int, item_id: int, data: PlanItemFeedbackIn
) -> PlanItemFeedbackOut:
    """Đã xong / quá khó / bỏ đánh dấu. "Quá khó" xếp AI lập lại lộ trình (chạy nền)."""
    item, plan = own_item(db, user_id, item_id)
    if not plan.is_current:
        raise HTTPException(status.HTTP_409_CONFLICT, "Lộ trình này đã được lập lại")
    item.status = {"done": "done", "too_hard": "skipped", "todo": "todo"}[data.status]
    db.commit()
    replan = False
    if data.status == "too_hard":
        replan = request_plan_refresh(db, user_id, plan.course_id, "plan_feedback").queued
    lessons = {item.lesson_id: db.get(Lesson, item.lesson_id)} if item.lesson_id else {}
    skills = {item.skill_id: db.get(Skill, item.skill_id)} if item.skill_id else {}
    completed = _completed(db, user_id, [item.lesson_id] if item.lesson_id else [])
    return PlanItemFeedbackOut(
        item=_item_out(item, lessons, skills, completed), replan_queued=replan
    )
