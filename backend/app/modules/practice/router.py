from typing import Annotated, Literal, NoReturn

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi import status as http_status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.practice import service
from app.modules.practice.schemas import (
    PracticeSessionCreateIn,
    PracticeSessionDetailOut,
    PracticeSessionFinishOut,
    PracticeSessionStartOut,
    PracticeSessionSummaryOut,
    SubmitAnswerIn,
    SubmitAnswerOut,
)
from app.modules.practice.service import (
    BadRequestError,
    ConflictError,
    NotFoundError,
    PracticeError,
)

router = APIRouter(prefix="/practice", tags=["practice"])
DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]

_ERROR_STATUS_MAP: dict[type[PracticeError], int] = {
    NotFoundError: http_status.HTTP_404_NOT_FOUND,
    ConflictError: http_status.HTTP_409_CONFLICT,
    BadRequestError: http_status.HTTP_400_BAD_REQUEST,
}


def _raise_http_error(exc: PracticeError) -> NoReturn:
    status_code = _ERROR_STATUS_MAP.get(type(exc), http_status.HTTP_400_BAD_REQUEST)
    raise HTTPException(status_code, str(exc)) from None


@router.get("/sessions", response_model=list[PracticeSessionSummaryOut])
def list_sessions(
    db: DB,
    user: CurrentUser,
    subject_id: int | None = None,
    status: Literal["active", "finished"] | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
):
    """List the authenticated learner's practice sessions, newest first."""
    return service.list_sessions(db, user.id, subject_id=subject_id, status=status, limit=limit)


@router.post(
    "/sessions",
    response_model=PracticeSessionStartOut,
    status_code=http_status.HTTP_201_CREATED,
)
def start_session(data: PracticeSessionCreateIn, db: DB, user: CurrentUser):
    """Create a new practice session and return sampled questions without answers."""
    try:
        return service.create_session(db, user.id, data)
    except PracticeError as exc:
        _raise_http_error(exc)


@router.get("/sessions/{session_id}", response_model=PracticeSessionDetailOut)
def get_session(session_id: int, db: DB, user: CurrentUser):
    """Return full state of a practice session owned by the learner."""
    try:
        return service.get_session(db, user.id, session_id)
    except PracticeError as exc:
        _raise_http_error(exc)


@router.post("/sessions/{session_id}/answers", response_model=SubmitAnswerOut)
def submit_answer(session_id: int, data: SubmitAnswerIn, db: DB, user: CurrentUser):
    """Submit an answer for a question in an active session and return immediate feedback."""
    try:
        return service.submit_answer(db, user.id, session_id, data)
    except PracticeError as exc:
        _raise_http_error(exc)


@router.post("/sessions/{session_id}/finish", response_model=PracticeSessionFinishOut)
def finish_session(session_id: int, db: DB, user: CurrentUser):
    """Finish a practice session and return total score and per-skill results."""
    try:
        return service.finish_session(db, user.id, session_id)
    except PracticeError as exc:
        _raise_http_error(exc)
