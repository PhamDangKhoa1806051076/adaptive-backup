from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.content import service
from app.modules.content.schemas import SkillOut, SubjectOut, UnitOut

router = APIRouter(
    prefix="/subjects",
    tags=["content"],
    dependencies=[Depends(get_current_user)],
)
DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


@router.get("", response_model=list[SubjectOut])
def list_subjects(db: DB):
    """Return all available learning subjects."""
    return service.list_subjects(db)


@router.get("/{subject_id}/skills", response_model=list[SkillOut])
def list_subject_skills(subject_id: int, db: DB):
    """Return all skills belonging to a subject."""
    skills = service.list_subject_skills(db, subject_id)
    if skills is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy môn học")
    return skills


@router.get("/{subject_id}/units", response_model=list[UnitOut])
def list_subject_units(subject_id: int, db: DB, user: CurrentUser):
    """Return chapters of a subject in order, with the learner's chapter-test results."""
    units = service.list_units(db, user.id, subject_id)
    if units is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy môn học")
    return units
