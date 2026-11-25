from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.ai.schemas import (
    AttentionLearnerOut,
    BehaviorAnalysisOut,
    InsightFeedbackIn,
    InsightOut,
    RefreshOut,
    Severity,
)
from app.modules.ai.service import (
    attention_learners,
    behavior_analysis,
    request_behavior_refresh,
    save_insight_feedback,
)
from app.modules.enrollment import (
    ensure_learning,
    get_enrollment,
    published_course,
    require_teacher,
)

router = APIRouter(tags=["ai"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]
InsightKind = Literal[
    "guessing",
    "rushing",
    "slow_pace",
    "abandoning",
    "skipping_video",
    "distracted",
    "cramming",
    "irregular",
    "inactive",
]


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
    """Xin phân tích lại; chạy nền. queued=false kèm lý do nếu không cần hoặc chưa chạy được."""
    ensure_learning(db, me, course_id)
    db.commit()
    return request_behavior_refresh(db, me.id, course_id)


@router.patch("/insights/behavior/{insight_id}/feedback", response_model=InsightOut)
def insight_feedback(insight_id: int, data: InsightFeedbackIn, db: DB, me: Me):
    """Người học phản hồi một nhận định: đúng với mình hay chưa đúng."""
    return save_insight_feedback(db, me.id, insight_id, data)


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


@router.get(
    "/courses/{course_id}/insights/behavior/attention",
    response_model=list[AttentionLearnerOut],
)
def attention(
    course_id: int,
    db: DB,
    me: Me,
    kind: InsightKind | None = None,
    severity: Severity | None = None,
):
    """Giảng viên xem danh sách học viên cần chú ý, lọc theo loại và mức độ."""
    published_course(db, course_id)
    require_teacher(db, me, course_id)
    return attention_learners(db, course_id, kind, severity)
