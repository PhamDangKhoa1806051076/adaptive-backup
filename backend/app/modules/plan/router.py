from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.ai.schemas import RefreshOut
from app.modules.enrollment import (
    ensure_learning,
    get_enrollment,
    published_course,
    require_teacher,
)
from app.modules.plan.schemas import PlanItemFeedbackIn, PlanItemFeedbackOut, PlanOut
from app.modules.plan.service import item_feedback, plan_view, request_plan_refresh

router = APIRouter(tags=["plan"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


@router.get("/plans/current", response_model=PlanOut)
def my_plan(course_id: int, db: DB, me: Me):
    """Lộ trình hiện tại của chính mình trong khóa: trạng thái từng bài, việc hôm nay và cả tuần."""
    published_course(db, course_id)
    return plan_view(db, me.id, course_id)


@router.post("/plans/refresh", response_model=RefreshOut, status_code=status.HTTP_202_ACCEPTED)
def refresh_plan(course_id: int, db: DB, me: Me):
    """Xin AI lập (lại) lộ trình; chạy nền."""
    ensure_learning(db, me, course_id)
    db.commit()
    return request_plan_refresh(db, me.id, course_id)


@router.patch("/plans/items/{item_id}", response_model=PlanItemFeedbackOut)
def plan_item_feedback(item_id: int, data: PlanItemFeedbackIn, db: DB, me: Me):
    """Người học đánh dấu một việc: đã xong, quá khó (AI lập lại lộ trình), hoặc bỏ đánh dấu."""
    return item_feedback(db, me.id, item_id, data)


@router.get("/courses/{course_id}/learners/{user_id}/plan", response_model=PlanOut)
def learner_plan(course_id: int, user_id: int, db: DB, me: Me):
    """Giảng viên xem lộ trình của một học viên."""
    published_course(db, course_id)
    require_teacher(db, me, course_id)
    enrollment = get_enrollment(db, user_id, course_id)
    if enrollment is None or enrollment.role != "learner":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy học viên trong khóa")
    return plan_view(db, user_id, course_id)
