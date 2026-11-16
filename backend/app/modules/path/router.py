from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.path import service
from app.modules.path.schemas import RecommendationAcceptOut, RecommendationOut

router = APIRouter(prefix="/recommendations", tags=["path"])
DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


@router.get("", response_model=list[RecommendationOut])
def get_recommendations(subject_id: int, db: DB, user: CurrentUser):
    """Return what the learner should do next in a subject (rank 0 first, up to 3 items)."""
    try:
        return service.get_recommendations(db, user.id, subject_id)
    except service.NotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from None


@router.post("/{recommendation_id}/accept", response_model=RecommendationAcceptOut)
def accept_recommendation(recommendation_id: int, db: DB, user: CurrentUser):
    """Record that the learner followed a suggestion. Calling it again keeps the first time."""
    try:
        return service.accept_recommendation(db, user.id, recommendation_id)
    except service.NotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from None
