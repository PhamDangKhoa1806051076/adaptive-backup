from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.analytics import service
from app.modules.analytics.schemas import AnalyticsSummaryOut

router = APIRouter(prefix="/analytics", tags=["analytics"])
DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


@router.get("/summary", response_model=AnalyticsSummaryOut)
def get_summary(subject_id: int, db: DB, user: CurrentUser):
    """Weekly learning metrics, minutes per day and active behavior flags in a subject."""
    try:
        return service.get_summary(db, user.id, subject_id)
    except service.NotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from None
