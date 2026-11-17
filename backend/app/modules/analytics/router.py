"""Router cho API phân tích hành vi và dự báo năng lực."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.analytics import service
from app.modules.analytics.schemas import SubjectAnalyticsOut
from app.modules.analytics.service import SubjectNotFoundError

router = APIRouter(prefix="/analytics", tags=["analytics"])
DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


@router.get("", response_model=SubjectAnalyticsOut)
def get_analytics(subject_id: int, db: DB, user: CurrentUser):
    """Return behavior analytics, learner segment, alerts, BKT trajectory, and skill details."""
    try:
        return service.get_subject_analytics(db, user.id, subject_id)
    except SubjectNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from None
