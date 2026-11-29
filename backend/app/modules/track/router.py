from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.ai.schemas import RefreshOut
from app.modules.track.advisor import get_advice, request_refresh, run_refresh
from app.modules.track.schemas import (
    ActiveTrackIn,
    BackgroundIn,
    BackgroundOut,
    TrackAdviceOut,
    TrackListOut,
    TrackMatrixOut,
)
from app.modules.track.service import build_matrix, list_tracks, set_active_track, set_background

router = APIRouter(prefix="/tracks", tags=["tracks"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


@router.get("", response_model=TrackListOut)
def tracks(db: DB, me: Me):
    """Các mục tiêu định hướng (4 chuyên ngành, 2 vai trò) và mục tiêu đang theo."""
    return list_tracks(db, me)


@router.put("/active", response_model=TrackMatrixOut)
def choose_track(data: ActiveTrackIn, db: DB, me: Me):
    """Chọn mục tiêu chính; trả ma trận của mục tiêu mới."""
    set_active_track(db, me, data.track_code)
    return build_matrix(db, me).out


@router.get("/matrix", response_model=TrackMatrixOut)
def track_matrix(db: DB, me: Me, track_code: str | None = None):
    """Ma trận Gần – Xa. Truyền mục tiêu khác mục tiêu đang theo là xem thử, không lưu gì."""
    return build_matrix(db, me, track_code).out


@router.put("/courses/{course_id}/background", response_model=BackgroundOut)
def mark_background(course_id: int, data: BackgroundIn, db: DB, me: Me):
    """Tự đánh dấu (hoặc gỡ) đã nắm nền tảng một môn: môn đó tính là đã vững để mở khóa môn sau."""
    set_background(db, me, course_id, data.known)
    return BackgroundOut(course_id=course_id, known=data.known)


@router.get("/advice", response_model=TrackAdviceOut)
def track_advice(db: DB, me: Me, track_code: str | None = None):
    """Lời khuyên liên môn, luôn trả ngay (bản AI đã cache hoặc bản tổng hợp tức thời)."""
    return get_advice(db, me, track_code)


@router.post("/advice/refresh", response_model=RefreshOut, status_code=status.HTTP_202_ACCEPTED)
def refresh_advice(background: BackgroundTasks, db: DB, me: Me, track_code: str | None = None):
    """Xin AI phân tích sâu (chạy nền, máy chỉ CPU mất vài phút); kết quả đọc lại qua GET /advice.

    Dữ liệu chưa đổi kể từ lần AI trước thì không chạy lại (up_to_date).
    """
    reason, job = request_refresh(db, me, track_code)
    if job is not None:
        background.add_task(run_refresh, db.get_bind(), *job)
    return RefreshOut(queued=job is not None, reason=reason)
