from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.practice import service
from app.modules.practice.schemas import (
    AnswerIn,
    AnswerResultOut,
    FinishIn,
    SessionEventsIn,
    SessionOut,
    SessionSummaryOut,
    StartSessionIn,
)

router = APIRouter(prefix="/practice", tags=["practice"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


@router.post("/sessions", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
def start_session(data: StartSessionIn, db: DB, me: Me):
    """Mở phiên: bài tập trong bài (lesson_exercise) hoặc luyện theo kỹ năng (practice)."""
    return service.start_session(db, me, data)


@router.get("/sessions/current", response_model=SessionOut | None)
def current_session(course_id: int, db: DB, me: Me):
    """Phiên đang mở trong khóa, để làm tiếp; null nếu không có."""
    return service.current_session(db, me, course_id)


@router.get("/sessions/{session_id}", response_model=SessionOut)
def get_session(session_id: int, db: DB, me: Me):
    return service.get_session(db, me, session_id)


@router.post("/sessions/{session_id}/answers", response_model=AnswerResultOut)
def answer(session_id: int, data: AnswerIn, db: DB, me: Me):
    """Trả lời một câu; trả về đúng/sai, lời giải và lý do từng phương án."""
    return service.answer(db, me, session_id, data)


@router.post("/sessions/{session_id}/events", status_code=status.HTTP_204_NO_CONTENT)
def record_events(session_id: int, data: SessionEventsIn, db: DB, me: Me):
    """Ghi thao tác trong lúc làm bài: rời tab, treo màn hình, mở gợi ý."""
    service.record_events(db, me, session_id, data.events)


@router.post("/sessions/{session_id}/finish", response_model=SessionSummaryOut)
def finish(session_id: int, data: FinishIn, db: DB, me: Me):
    """Nộp bài (submitted) hoặc bỏ dở (abandoned)."""
    return service.finish(db, me, session_id, data.reason)
