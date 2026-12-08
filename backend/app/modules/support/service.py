"""Yêu cầu hỗ trợ: sinh viên/học sinh nhờ cán bộ (người thật), cán bộ xem và cập nhật."""

import threading
import time
from collections import deque

from fastapi import HTTPException, status
from sqlalchemy import case, select
from sqlalchemy.orm import Session

from app.models.support import SupportRequest
from app.models.user import User
from app.modules.advising import service as advising
from app.modules.support.schemas import PublicSupportIn, SupportIn, SupportPatch
from app.modules.support.triage import TOPIC_LABELS, Triage, classify

STAFF_ROLES = ("teacher", "admin")
PUBLIC_LIMIT = 5  # mỗi IP tối đa 5 yêu cầu / giờ (trang tuyển sinh không đăng nhập)
PUBLIC_WINDOW = 3600

_lock = threading.Lock()
_sent: dict[str, deque[float]] = {}


def require_staff(user: User) -> None:
    if user.role not in STAFF_ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Chỉ cán bộ (giảng viên, quản trị) xem được")


def _triage(question: str, note: str | None, transcript: list, default: str):
    asked = [line.content for line in transcript if line.role in ("user", "learner")]
    found = classify(" \n".join([question, note or ""]), default)
    if not found.crisis and any(classify(a).crisis for a in asked):
        return classify("muốn chết")  # câu trước trong chat đã có dấu hiệu khủng hoảng
    return found


def _transcript(lines: list) -> list[dict] | None:
    return [line.model_dump() for line in lines] or None


def create(db: Session, user: User, data: SupportIn) -> SupportRequest:
    default = "hoc_vu" if data.source == "advising" else "khac"
    found = _triage(data.question, data.note, data.transcript, default)
    req = SupportRequest(
        user_id=user.id,
        contact=(data.contact or "").strip() or None,
        source=data.source,
        topic=found.topic,
        crisis=found.crisis,
        question=data.question.strip(),
        note=(data.note or "").strip() or None,
        transcript=_transcript(data.transcript),
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


def _throttle(ip: str) -> None:
    now = time.monotonic()
    with _lock:
        sent = _sent.setdefault(ip, deque())
        while sent and now - sent[0] > PUBLIC_WINDOW:
            sent.popleft()
        if len(sent) >= PUBLIC_LIMIT:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "Bạn đã gửi nhiều yêu cầu, cán bộ sẽ liên hệ sớm. Thử lại sau nhé.",
            )
        sent.append(now)


def create_public(db: Session, ip: str, data: PublicSupportIn) -> SupportRequest:
    _throttle(ip)
    found = _triage(data.question, data.note, data.transcript, "tuyen_sinh")
    if found.topic == "hoc_vu":  # thí sinh chưa có học vụ: "24 điểm A01..." là chuyện tuyển sinh
        found = Triage("tuyen_sinh", found.crisis)
    req = SupportRequest(
        contact_name=data.name.strip(),
        contact=data.contact.strip(),
        source="admission",
        topic=found.topic,
        crisis=found.crisis,
        question=data.question.strip(),
        note=(data.note or "").strip() or None,
        transcript=_transcript(data.transcript),
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


def mine(db: Session, user: User) -> list[SupportRequest]:
    stmt = (
        select(SupportRequest)
        .where(SupportRequest.user_id == user.id)
        .order_by(SupportRequest.created_at.desc(), SupportRequest.id.desc())
    )
    return list(db.scalars(stmt))


def staff_list(
    db: Session, status_: str | None = None, topic: str | None = None, limit: int = 200
) -> list[SupportRequest]:
    """Khủng hoảng chưa xong lên đầu, rồi mới nhất trước."""
    stmt = select(SupportRequest)
    if status_:
        stmt = stmt.where(SupportRequest.status == status_)
    if topic:
        stmt = stmt.where(SupportRequest.topic == topic)
    urgent = case((SupportRequest.crisis & (SupportRequest.status != "done"), 0), else_=1)
    stmt = stmt.order_by(urgent, SupportRequest.created_at.desc(), SupportRequest.id.desc())
    return list(db.scalars(stmt.limit(limit)))


def update(db: Session, staff: User, req_id: int, data: SupportPatch) -> SupportRequest:
    req = db.get(SupportRequest, req_id)
    if req is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy yêu cầu")
    if data.status is not None:
        req.status = data.status
    if data.staff_note is not None:
        req.staff_note = data.staff_note.strip() or None
    req.handled_by = staff.id
    db.commit()
    db.refresh(req)
    return req


def out(req: SupportRequest) -> dict:
    return {
        "id": req.id,
        "source": req.source,
        "topic": req.topic,
        "topic_label": TOPIC_LABELS[req.topic],
        "crisis": req.crisis,
        "question": req.question,
        "note": req.note,
        "status": req.status,
        "staff_note": req.staff_note,
        "created_at": req.created_at,
        "updated_at": req.updated_at,
    }


def staff_out(db: Session, req: SupportRequest) -> dict:
    user = db.get(User, req.user_id) if req.user_id else None
    handler = db.get(User, req.handled_by) if req.handled_by else None
    if user is not None:
        requester = f"{user.full_name} ({user.email})"
    else:
        requester = f"{req.contact_name or 'Khách'} (trang tuyển sinh)"
    return {
        **out(req),
        "user_id": req.user_id,
        "requester": requester,
        "contact": req.contact,
        "transcript": req.transcript,
        "handled_by_name": handler.full_name if handler else None,
    }


def student_profile(db: Session, req_id: int) -> dict:
    """Cán bộ mở yêu cầu là thấy ngay GPA, nợ môn, cảnh báo, học phí kỳ tới của sinh viên đó."""
    req = db.get(SupportRequest, req_id)
    if req is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy yêu cầu")
    user = db.get(User, req.user_id) if req.user_id else None
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Yêu cầu từ khách, không có hồ sơ học vụ")
    student = f"{user.full_name} ({user.email})"
    if not advising.list_grades(db, user):
        return {"student": student, "has_grades": False, "summary": None, "finance": None}
    return {
        "student": student,
        "has_grades": True,
        "summary": advising.summary(db, user),
        "finance": advising.finance(db, user),
    }
