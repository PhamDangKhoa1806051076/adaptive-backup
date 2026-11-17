"""Lộ trình học: lịch ôn ngắt quãng theo kỹ năng và nhật ký gợi ý việc nên học tiếp."""

import enum
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class ReasonCode(enum.StrEnum):
    """Lý do của một gợi ý, xếp theo thứ tự ưu tiên của luật lộ trình."""

    RESUME = "RESUME"  # đang có phiên luyện dở
    STUCK = "STUCK"  # luyện nhiều mà năng lực không lên
    REVIEW_DUE = "REVIEW_DUE"  # kỹ năng đã thành thạo đến hạn ôn
    CONTINUE = "CONTINUE"  # tiếp tục kỹ năng đang luyện
    NEW_LESSON = "NEW_LESSON"  # kỹ năng yếu nhất, bài giảng chưa mở
    WEAKEST = "WEAKEST"  # kỹ năng yếu nhất, bài giảng đã mở
    EARLY_REVIEW = "EARLY_REVIEW"  # mọi kỹ năng đã thành thạo, ôn sớm
    RUSHING = "RUSHING"  # làm quá nhanh (đoán mò) ở một kỹ năng: xem lại bài giảng
    REVIEW_FIRST = "REVIEW_FIRST"  # quá nhiều kỹ năng quá hạn ôn: ôn trước, tạm dừng bài mới


class SkillReview(Base):
    """Lịch ôn của một kỹ năng đã thành thạo. Chỉ tồn tại khi p(L) đang ở mức thành thạo."""

    __tablename__ = "skill_review"
    __table_args__ = (
        UniqueConstraint("user_id", "skill_id", name="uq_skill_review_user_id_skill_id"),
        CheckConstraint("interval_days > 0", name="ck_skill_review_interval_days"),
        CheckConstraint("reps >= 0", name="ck_skill_review_reps"),
        Index("ix_skill_review_user_id_due_at", "user_id", "due_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="CASCADE"))
    # Khoảng cách ôn hiện tại (ngày): 1 → 2,5 → 6,25…
    interval_days: Mapped[float] = mapped_column(Float)
    # Số lần ôn đúng liên tiếp
    reps: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Recommendation(Base):
    """Nhật ký gợi ý đã hiện cho người học.

    Chỉ thêm dòng, không sửa; riêng accepted_at được ghi khi người học làm theo gợi ý.
    """

    __tablename__ = "recommendations"
    __table_args__ = (
        CheckConstraint("rank BETWEEN 0 AND 2", name="ck_recommendations_rank"),
        Index(
            "ix_recommendations_user_id_subject_id_created_at",
            "user_id",
            "subject_id",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="RESTRICT"))
    skill_id: Mapped[int | None] = mapped_column(ForeignKey("skills.id", ondelete="RESTRICT"))
    # Có giá trị khi gợi ý là xem bài giảng
    lesson_id: Mapped[int | None] = mapped_column(ForeignKey("lessons.id", ondelete="RESTRICT"))
    reason_code: Mapped[ReasonCode] = mapped_column(
        Enum(
            ReasonCode,
            name="recommendation_reason",
            values_callable=lambda e: [m.value for m in e],
        )
    )
    # 0 là gợi ý chính, 1–2 là lựa chọn khác
    rank: Mapped[int] = mapped_column(SmallInteger)
    # Năng lực của kỹ năng lúc gợi ý
    p_mastery: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
