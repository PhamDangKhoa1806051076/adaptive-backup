from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.advising import service
from app.modules.advising.schemas import (
    CurriculumOut,
    FinanceOut,
    GradeIn,
    GradeOut,
    GradePatch,
    SimulateIn,
    SimulateOut,
    SummaryOut,
)

router = APIRouter(prefix="/advising", tags=["advising"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


@router.get("/curriculum", response_model=CurriculumOut)
def curriculum(db: DB, me: Me):
    """Chương trình đào tạo mẫu, thang điểm và nguồn quy chế."""
    return service.curriculum(db)


@router.get("/grades", response_model=list[GradeOut])
def grades(db: DB, me: Me):
    """Bảng điểm của tôi, theo học kỳ."""
    return [service.grade_out(g) for g in service.list_grades(db, me)]


@router.post("/grades", response_model=GradeOut, status_code=status.HTTP_201_CREATED)
def add_grade(data: GradeIn, db: DB, me: Me):
    return service.grade_out(service.add_grade(db, me, data))


@router.patch("/grades/{grade_id}", response_model=GradeOut)
def update_grade(grade_id: int, data: GradePatch, db: DB, me: Me):
    return service.grade_out(service.update_grade(db, me, grade_id, data))


@router.delete("/grades/{grade_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_grade(grade_id: int, db: DB, me: Me):
    service.delete_grade(db, me, grade_id)


@router.get("/summary", response_model=SummaryOut)
def summary(db: DB, me: Me):
    """GPA, xếp loại, nợ môn và môn bị chặn, gợi ý cải thiện, cảnh báo học tập (code tính)."""
    return service.summary(db, me)


@router.post("/simulate", response_model=SimulateOut)
def simulate(data: SimulateIn, db: DB, me: Me):
    """Thử học lại / cải thiện với điểm dự kiến và xem GPA mục tiêu lúc ra trường cần gì."""
    return service.simulate(db, me, data.target_gpa, data.retakes)


@router.get("/finance", response_model=FinanceOut)
def finance(db: DB, me: Me):
    """Học phí ước tính 2 phương án kỳ tới (tiết kiệm / đủ tải) và xét học bổng (số liệu mẫu)."""
    return service.finance(db, me)
