"""Nhóm 8: yêu cầu hỗ trợ chuyển cho cán bộ (người thật).

Sinh viên đăng nhập gửi từ khung chat tư vấn (user_id); học sinh hỏi tuyển sinh không đăng nhập
để lại tên và cách liên lạc (contact). Chủ đề và cờ khủng hoảng do bộ phân loại từ khóa gán.
"""

from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import check_in, created_at_column, updated_at_column

SUPPORT_TOPICS = ("hoc_vu", "tai_chinh", "tuyen_sinh", "tam_ly", "khac")
SUPPORT_SOURCES = ("advising", "admission", "lesson", "track")
SUPPORT_STATUSES = ("new", "in_progress", "done")


class SupportRequest(Base):
    __tablename__ = "support_requests"
    __table_args__ = (
        check_in("topic", SUPPORT_TOPICS, "ck_support_requests_topic"),
        check_in("source", SUPPORT_SOURCES, "ck_support_requests_source"),
        check_in("status", SUPPORT_STATUSES, "ck_support_requests_status"),
        CheckConstraint(
            "user_id IS NOT NULL OR contact IS NOT NULL", name="ck_support_requests_who"
        ),
        Index("ix_support_requests_status_created", "status", "created_at"),
        Index("ix_support_requests_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    contact_name: Mapped[str | None] = mapped_column(String(120))
    contact: Mapped[str | None] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(Text)
    topic: Mapped[str] = mapped_column(Text)
    crisis: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    question: Mapped[str] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    # Vài tin chat gần nhất [{role, content}] để cán bộ đọc bối cảnh
    transcript: Mapped[list | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(Text, default="new", server_default=text("'new'"))
    staff_note: Mapped[str | None] = mapped_column(Text)
    handled_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()
