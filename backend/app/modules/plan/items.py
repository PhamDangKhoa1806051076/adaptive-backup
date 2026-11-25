"""Phần nhẹ của lộ trình (chỉ đọc bảng), dùng được từ luồng làm bài mà không kéo theo phần AI."""

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.ai import LearningPlan, PlanItem


def current_plan(db: Session, user_id: int, course_id: int) -> LearningPlan | None:
    return db.scalar(
        select(LearningPlan).where(
            LearningPlan.user_id == user_id,
            LearningPlan.course_id == course_id,
            LearningPlan.is_current.is_(True),
        )
    )


def own_item(db: Session, user_id: int, item_id: int) -> tuple[PlanItem, LearningPlan]:
    row = db.execute(
        select(PlanItem, LearningPlan)
        .join(LearningPlan, LearningPlan.id == PlanItem.plan_id)
        .where(PlanItem.id == item_id, LearningPlan.user_id == user_id)
    ).one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy việc trong lộ trình")
    return row[0], row[1]


def practice_item(db: Session, user_id: int, course_id: int, item_id: int) -> PlanItem:
    """Việc luyện tập trong lộ trình hiện tại mà phiên sắp mở thực hiện."""
    item, plan = own_item(db, user_id, item_id)
    if plan.course_id != course_id or not plan.is_current or item.kind != "practice":
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Việc trong lộ trình không hợp lệ"
        )
    return item


def mark_item_done(db: Session, item_id: int | None) -> None:
    """Phiên làm theo lộ trình đã nộp bài: việc đó tính là xong. Người gọi tự commit."""
    if item_id is None:
        return
    item = db.get(PlanItem, item_id)
    if item is not None and item.status == "todo":
        item.status = "done"


def has_plan(db: Session, user_id: int, course_id: int) -> bool:
    return current_plan(db, user_id, course_id) is not None
