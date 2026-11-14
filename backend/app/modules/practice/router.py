from typing import Annotated, NoReturn

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.practice import service
from app.modules.practice.schemas import (
    PracticeSessionCreateIn,
    PracticeSessionFinishOut,
    PracticeSessionStartOut,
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
    NotFoundError: status.HTTP_404_NOT_FOUND,
    ConflictError: status.HTTP_409_CONFLICT,
    BadRequestError: status.HTTP_400_BAD_REQUEST,
}


def _raise_http_error(exc: PracticeError) -> NoReturn:
    status_code = _ERROR_STATUS_MAP.get(type(exc), status.HTTP_400_BAD_REQUEST)
    raise HTTPException(status_code, str(exc)) from None


@router.post(
    "/sessions",
    response_model=PracticeSessionStartOut,
    status_code=status.HTTP_201_CREATED,
)
def start_session(data: PracticeSessionCreateIn, db: DB, user: CurrentUser):
    """Create a new practice session and return sampled questions without answers."""
    try:
        return service.create_session(db, user.id, data)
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
