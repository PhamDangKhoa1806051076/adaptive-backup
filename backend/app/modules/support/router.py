"""Nhờ cán bộ hỗ trợ: sinh viên gửi từ khung chat tư vấn; giảng viên / quản trị xử lý."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.support import service
from app.modules.support.schemas import (
    PublicSupportIn,
    StaffSupportOut,
    StudentProfileOut,
    SupportIn,
    SupportOut,
    SupportPatch,
    Topic,
)
from app.modules.support.schemas import Status as ReqStatus

router = APIRouter(prefix="/support", tags=["support"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


@router.post("/requests", response_model=SupportOut, status_code=status.HTTP_201_CREATED)
def create(data: SupportIn, db: DB, me: Me):
    """Nhờ cán bộ: hệ thống tự gán chủ đề và cờ khủng hoảng, kèm vài tin chat gần nhất."""
    return service.out(service.create(db, me, data))


@router.post("/public", response_model=SupportOut, status_code=status.HTTP_201_CREATED)
def create_public(data: PublicSupportIn, request: Request, db: DB):
    """Học sinh (không đăng nhập) ở trang tuyển sinh để lại tên + cách liên lạc."""
    ip = request.client.host if request.client else "unknown"
    return service.out(service.create_public(db, ip, data))


@router.get("/requests/mine", response_model=list[SupportOut])
def mine(db: DB, me: Me):
    return [service.out(r) for r in service.mine(db, me)]


@router.get("/requests", response_model=list[StaffSupportOut])
def staff_list(
    db: DB,
    me: Me,
    status_: Annotated[ReqStatus | None, Query(alias="status")] = None,
    topic: Topic | None = None,
):
    """Cán bộ: mọi yêu cầu, khủng hoảng chưa xử lý xong lên đầu."""
    service.require_staff(me)
    return [service.staff_out(db, r) for r in service.staff_list(db, status_, topic)]


@router.patch("/requests/{req_id}", response_model=StaffSupportOut)
def update(req_id: int, data: SupportPatch, db: DB, me: Me):
    service.require_staff(me)
    return service.staff_out(db, service.update(db, me, req_id, data))


@router.get("/requests/{req_id}/profile", response_model=StudentProfileOut)
def student_profile(req_id: int, db: DB, me: Me):
    """Cán bộ: hồ sơ học vụ của sinh viên gửi yêu cầu (chỉ xem, không sửa)."""
    service.require_staff(me)
    return service.student_profile(db, req_id)
