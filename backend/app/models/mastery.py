"""Trạng thái làm chủ kỹ năng (BKT) của người học."""

from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class SkillMastery(Base):
    """Xác suất làm chủ kỹ năng p(L) theo mô hình BKT của một người học."""

    __tablename__ = "skill_mastery"
    __table_args__ = (
        UniqueConstraint("user_id", "skill_id", name="uq_skill_mastery_user_id_skill_id"),
        CheckConstraint("p_mastery >= 0 AND p_mastery <= 1", name="ck_skill_mastery_p_mastery"),
        CheckConstraint(
            "attempts_count >= 0 AND correct_count BETWEEN 0 AND attempts_count",
            name="ck_skill_mastery_counts",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="CASCADE"))
    p_mastery: Mapped[float] = mapped_column(Float)
    attempts_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    correct_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
