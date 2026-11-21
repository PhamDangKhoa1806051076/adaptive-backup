from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.learning import service
from app.modules.learning.schemas import GoalIn, GoalOut, LessonEventsIn, LessonProgressOut

router = APIRouter(tags=["learning"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


@router.get("/courses/{course_id}/goal", response_model=GoalOut | None)
def get_goal(course_id: int, db: DB, me: Me):
    """Mục tiêu của người học trong khóa; null nếu chưa đặt."""
    return service.get_goal(db, me, course_id)


@router.put("/courses/{course_id}/goal", response_model=GoalOut)
def set_goal(course_id: int, data: GoalIn, db: DB, me: Me):
    """Đặt hoặc sửa mục tiêu: % đúng mong muốn, ngày thi, số phút mỗi ngày."""
    return service.set_goal(db, me, course_id, data)


@router.get("/lessons/{lesson_id}/progress", response_model=LessonProgressOut)
def get_progress(lesson_id: int, db: DB, me: Me):
    return service.get_progress(db, me, lesson_id)


@router.post("/lessons/{lesson_id}/events", response_model=LessonProgressOut)
def record_events(lesson_id: int, data: LessonEventsIn, db: DB, me: Me):
    """Ghi thao tác trên trang bài học (gửi theo lô), trả tiến độ mới."""
    return service.record_lesson_events(db, me, lesson_id, data.events)
