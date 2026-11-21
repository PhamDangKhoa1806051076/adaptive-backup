from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.enrollment import get_enrollment, published_course, require_teacher
from app.modules.profile.builder import build_profile

router = APIRouter(tags=["profile"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


@router.get("/profile", response_model=dict[str, Any])
def my_profile(course_id: int, db: DB, me: Me):
    """Hồ sơ học của chính mình trong khóa: đúng bản dữ liệu mà AI sẽ đọc."""
    published_course(db, course_id)
    return build_profile(db, me.id, course_id)


@router.get("/courses/{course_id}/learners/{user_id}/profile", response_model=dict[str, Any])
def learner_profile(course_id: int, user_id: int, db: DB, me: Me):
    """Giảng viên xem hồ sơ một học viên của khóa."""
    published_course(db, course_id)
    require_teacher(db, me, course_id)
    enrollment = get_enrollment(db, user_id, course_id)
    if enrollment is None or enrollment.role != "learner":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy học viên trong khóa")
    return build_profile(db, user_id, course_id)
