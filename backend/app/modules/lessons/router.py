from typing import Annotated, NoReturn

from fastapi import APIRouter, Depends, HTTPException
from fastapi import status as http_status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.lessons import service
from app.modules.lessons.schemas import (
    LessonDetailOut,
    LessonProgressIn,
    LessonProgressOut,
    LessonProgressRecordOut,
    SkillLessonsOut,
)
from app.modules.lessons.service import BadRequestError, LessonError, NotFoundError

router = APIRouter(tags=["lessons"])
DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]

_ERROR_STATUS_MAP: dict[type[LessonError], int] = {
    NotFoundError: http_status.HTTP_404_NOT_FOUND,
    BadRequestError: http_status.HTTP_400_BAD_REQUEST,
}


def _raise_http_error(exc: LessonError) -> NoReturn:
    status_code = _ERROR_STATUS_MAP.get(type(exc), http_status.HTTP_400_BAD_REQUEST)
    raise HTTPException(status_code, str(exc)) from None


@router.get("/subjects/{subject_id}/lessons", response_model=list[SkillLessonsOut])
def list_lessons(subject_id: int, db: DB, user: CurrentUser):
    """List active lessons grouped by skill for a subject, with learner progress."""
    try:
        return service.list_lessons(db, user.id, subject_id)
    except LessonError as exc:
        _raise_http_error(exc)


@router.get("/lessons/{lesson_id}", response_model=LessonDetailOut)
def get_lesson(lesson_id: int, db: DB, user: CurrentUser):
    """Return full lesson detail, prerequisites, embedded video, and learner progress."""
    try:
        return service.get_lesson(db, user.id, lesson_id)
    except LessonError as exc:
        _raise_http_error(exc)


@router.post("/lessons/{lesson_id}/open", response_model=LessonProgressOut)
def open_lesson(lesson_id: int, db: DB, user: CurrentUser):
    """Record that the authenticated learner opened a lesson."""
    try:
        return service.open_lesson(db, user.id, lesson_id)
    except LessonError as exc:
        _raise_http_error(exc)


@router.post("/lessons/{lesson_id}/progress", response_model=LessonProgressRecordOut)
def record_progress(lesson_id: int, data: LessonProgressIn, db: DB, user: CurrentUser):
    """Record video playback progress and mark completed once 80% watched."""
    try:
        return service.record_progress(db, user.id, lesson_id, data)
    except LessonError as exc:
        _raise_http_error(exc)


@router.post("/lessons/{lesson_id}/complete", response_model=LessonProgressOut)
def complete_lesson(lesson_id: int, db: DB, user: CurrentUser):
    """Manually mark an active lesson as completed."""
    try:
        return service.complete_lesson(db, user.id, lesson_id)
    except LessonError as exc:
        _raise_http_error(exc)
