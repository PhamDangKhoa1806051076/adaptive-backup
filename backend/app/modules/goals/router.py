from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.goals import service, today
from app.modules.goals.schemas import GoalIn, GoalOut, GoalStateOut, PlanOut, TodayOut

router = APIRouter(prefix="/subjects/{subject_id}", tags=["goals"])
DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def _not_found(exc: Exception) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, str(exc))


@router.get("/goal", response_model=GoalStateOut)
def get_goal(subject_id: int, db: DB, user: CurrentUser):
    """Learner goal in a subject and the latest placement test."""
    try:
        return service.get_state(db, user.id, subject_id)
    except service.NotFoundError as exc:
        raise _not_found(exc) from None


@router.put("/goal", response_model=GoalOut)
def put_goal(subject_id: int, data: GoalIn, db: DB, user: CurrentUser):
    """Create or update the learner goal in a subject."""
    try:
        return service.set_goal(db, user.id, subject_id, data)
    except service.NotFoundError as exc:
        raise _not_found(exc) from None


@router.get("/plan", response_model=PlanOut)
def get_plan(subject_id: int, db: DB, user: CurrentUser):
    """Plan toward the goal: predicted score, questions and minutes per day needed."""
    try:
        return service.get_plan(db, user.id, subject_id)
    except service.NotFoundError as exc:
        raise _not_found(exc) from None


@router.get("/today", response_model=TodayOut)
def get_today(subject_id: int, db: DB, user: CurrentUser):
    """Today's task list built from the goal, the path policy and due reviews."""
    try:
        return today.get_today(db, user.id, subject_id)
    except service.NotFoundError as exc:
        raise _not_found(exc) from None
