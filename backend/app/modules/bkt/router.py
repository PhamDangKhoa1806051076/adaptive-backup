from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.bkt import service
from app.modules.bkt.schemas import SkillMasteryOut
from app.modules.bkt.service import SubjectNotFoundError

router = APIRouter(prefix="/mastery", tags=["bkt"])
DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


@router.get("", response_model=list[SkillMasteryOut])
def get_subject_mastery(subject_id: int, db: DB, user: CurrentUser):
    """Return the authenticated learner's BKT mastery across all skills of a subject."""
    try:
        return service.list_subject_mastery(db, user.id, subject_id)
    except SubjectNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from None
