"""API tư vấn tuyển sinh công khai: không cần đăng nhập, mọi số liệu là số liệu mẫu."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.modules.admissions import calc, chat
from app.modules.admissions.data import load_catalog
from app.modules.admissions.schemas import (
    AdmissionChatIn,
    CheckIn,
    CheckOut,
    InterestIn,
    InterestOut,
    ProgramsOut,
)
from app.modules.tutor.router import _closing

router = APIRouter(prefix="/admissions", tags=["admissions"])
DB = Annotated[Session, Depends(get_db)]


@router.get("/programs", response_model=ProgramsOut)
def programs():
    """Ngành, tổ hợp, điểm chuẩn mẫu 3 năm, mức ưu tiên và câu hỏi trắc nghiệm sở thích."""
    cat = load_catalog()
    return {
        "source": cat.source,
        "rules_source": cat.rules_source,
        "years": list(cat.years),
        "methods": [
            {"code": m, "label": v["label"], "scale": v["scale"]} for m, v in cat.methods.items()
        ],
        "combos": [{"code": c, "subjects": list(s)} for c, s in cat.combos.items()],
        "areas": [o.__dict__ for o in cat.areas],
        "groups": [o.__dict__ for o in cat.groups],
        "questions": [
            {"dimension": d, "label": calc.DIM_LABELS.get(d, d), "text": q}
            for d, q in zip(cat.dimensions, cat.questions, strict=True)
        ],
        "programs": [
            {
                "code": p.code,
                "track": p.track,
                "title": p.title,
                "summary": p.summary,
                "careers": list(p.careers),
                "combos": list(p.combos),
                "quota": p.quota,
                "cutoffs": {
                    m: [{"year": y, "score": by_year[y]} for y in cat.years if y in by_year]
                    for m, by_year in p.cutoffs.items()
                },
            }
            for p in cat.programs
        ],
        "ai_mode": settings.AI_PROVIDER,
    }


def _bad(e: ValueError) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e))


@router.post("/check", response_model=CheckOut)
def check(data: CheckIn):
    """Điểm xét tuyển (3 môn + ưu tiên) so với điểm chuẩn mẫu năm gần nhất của từng ngành."""
    try:
        return calc.check_scores(load_catalog(), data.combo, data.scores, data.area, data.group)
    except ValueError as e:
        raise _bad(e) from e


@router.post("/interest", response_model=InterestOut)
def interest(data: InterestIn):
    """Xếp ngành theo câu trả lời trắc nghiệm sở thích (0–5 cho mỗi câu)."""
    try:
        return {"programs": calc.interest_match(load_catalog(), data.answers)}
    except ValueError as e:
        raise _bad(e) from e


@router.post("/chat")
def ask(data: AdmissionChatIn, request: Request, db: DB):
    """Hỏi tư vấn viên tuyển sinh AI; trả lời stream dạng Server-Sent Events (meta, delta, done
    hoặc error) như gia sư. Không lưu lịch sử: trình duyệt gửi kèm tối đa 6 tin gần nhất."""
    ip = request.client.host if request.client else "unknown"
    turn = chat.prepare_turn(db, ip, data)
    return StreamingResponse(
        _closing(chat.stream_turn(db.get_bind(), turn)),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
