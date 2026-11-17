"""Mục tiêu học của người học trong một môn (điểm muốn đạt, ngày thi, phút mỗi ngày)."""

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class LearnerGoal(Base):
    __tablename__ = "learner_goals"
    __table_args__ = (
        UniqueConstraint("user_id", "subject_id", name="uq_learner_goals_user_id_subject_id"),
        CheckConstraint("target_percent BETWEEN 1 AND 100", name="ck_learner_goals_target"),
        CheckConstraint("daily_minutes BETWEEN 5 AND 240", name="ck_learner_goals_daily_minutes"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"))
    # Mục tiêu = % câu đúng Part 5–6 muốn đạt
    target_percent: Mapped[int] = mapped_column(Integer)
    exam_date: Mapped[date | None] = mapped_column(Date)
    daily_minutes: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class DailyPlan(Base):
    """Danh sách việc trong một ngày (giờ địa phương), dựng một lần rồi giữ cố định trong ngày
    để người học thấy việc nào đã xong. Dựng lại khi mục tiêu hoặc kiểm tra đầu vào thay đổi."""

    __tablename__ = "daily_plans"
    __table_args__ = (
        UniqueConstraint("user_id", "subject_id", "day", name="uq_daily_plans_user_subject_day"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    budget_minutes: Mapped[int] = mapped_column(Integer)
    tasks: Mapped[list] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
