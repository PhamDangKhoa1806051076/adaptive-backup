from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.modules.content import service
from app.modules.content.schemas import SkillOut, SubjectOut

router = APIRouter(
    prefix="/subjects",
    tags=["content"],
    dependencies=[Depends(get_current_user)],
)
DB = Annotated[Session, Depends(get_db)]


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
