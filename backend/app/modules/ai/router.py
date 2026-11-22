from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.ai.queue import enqueue
from app.modules.ai.schemas import BehaviorAnalysisOut, RefreshOut
from app.modules.ai.service import behavior_analysis
from app.modules.enrollment import (
    ensure_learning,
    get_enrollment,
    published_course,
    require_teacher,
)

router = APIRouter(tags=["ai"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


@router.get("/insights/behavior", response_model=BehaviorAnalysisOut)
def my_behavior(course_id: int, db: DB, me: Me):
    """Nhận xét của AI về cách học của chính mình trong khóa (bản mới nhất đã qua kiểm)."""
    published_course(db, course_id)
    return behavior_analysis(db, me.id, course_id)


@router.post(
    "/insights/behavior/refresh",
    response_model=RefreshOut,
    status_code=status.HTTP_202_ACCEPTED,
)
def refresh_behavior(course_id: int, db: DB, me: Me):
    """Xin phân tích lại; chạy nền. queued=false nếu đang có một lần chờ chạy."""
    ensure_learning(db, me, course_id)
    run = enqueue(db, me.id, course_id, "behavior", "user_click")
    db.commit()
    return RefreshOut(queued=run is not None)


@router.get(
    "/courses/{course_id}/learners/{user_id}/insights/behavior",
    response_model=BehaviorAnalysisOut,
)
def learner_behavior(course_id: int, user_id: int, db: DB, me: Me):
    """Giảng viên xem nhận xét hành vi của một học viên."""
    published_course(db, course_id)
    require_teacher(db, me, course_id)
    enrollment = get_enrollment(db, user_id, course_id)
    if enrollment is None or enrollment.role != "learner":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy học viên trong khóa")
    return behavior_analysis(db, user_id, course_id)
