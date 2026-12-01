from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.modules.tutor import service
from app.modules.tutor.schemas import ChatIn, ClearOut, TutorHistoryOut, TutorMessageOut

router = APIRouter(prefix="/tutor", tags=["tutor"])
DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(get_current_user)]


def _scope(db: Session, me: User, scope: str, lesson_id: int | None, track_code: str | None):
    return service.resolve_scope(db, me, lesson_id if scope == "lesson" else None, track_code)


@router.get("/messages", response_model=TutorHistoryOut)
def history(
    db: DB,
    me: Me,
    scope: Literal["lesson", "track"],
    lesson_id: int | None = None,
    track_code: str | None = None,
):
    """Lịch sử trò chuyện của một bài hoặc một mục tiêu (100 tin gần nhất)."""
    sc = _scope(db, me, scope, lesson_id, track_code)
    return TutorHistoryOut(
        scope=sc.kind,
        title=sc.title,
        track_code=sc.track_code,
        ai_mode=settings.AI_PROVIDER,
        messages=[
            TutorMessageOut(
                id=m.id,
                role=m.role,
                content=m.content,
                citations=m.citations or [],
                created_at=m.created_at,
            )
            for m in service.list_messages(db, me, sc)
        ],
    )


@router.delete("/messages", response_model=ClearOut)
def clear(
    db: DB,
    me: Me,
    scope: Literal["lesson", "track"],
    lesson_id: int | None = None,
    track_code: str | None = None,
):
    """Bắt đầu cuộc trò chuyện mới: xóa lịch sử của bài / mục tiêu này."""
    sc = _scope(db, me, scope, lesson_id, track_code)
    return ClearOut(deleted=service.clear_messages(db, me, sc))


@router.post("/chat")
def chat(data: ChatIn, db: DB, me: Me):
    """Hỏi gia sư; trả lời stream dạng Server-Sent Events.

    Sự kiện: `meta` (đoạn trích tìm được), `delta` (từng mẩu chữ), rồi `done` (nguồn đã trích,
    cảnh báo hậu kiểm, id tin) hoặc `error`.
    """
    sc = _scope(db, me, data.scope, data.lesson_id, data.track_code)
    turn = service.prepare_turn(db, me, sc, data.message)
    return StreamingResponse(
        service.stream_turn(db.get_bind(), turn),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
