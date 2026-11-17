"""Hoạt động luyện tập: phiên làm bài và từng lượt trả lời (dữ liệu đầu vào cho BKT)."""

import enum
from datetime import datetime, timedelta

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class PracticeMode(enum.StrEnum):
    PRACTICE = "practice"  # người học tự chọn kỹ năng
    ADAPTIVE = "adaptive"  # hệ thống tự chọn câu theo lộ trình
    MOCK = "mock"  # thi thử: trộn mọi kỹ năng, có giới hạn thời gian, nộp xong mới xem đáp án
    UNIT_TEST = "unit_test"  # kiểm tra chương: câu từ các kỹ năng của một chương
    PLACEMENT = "placement"  # kiểm tra đầu vào: vài câu mỗi kỹ năng, BKT không cộng p_learn


# Thi thử: mỗi câu 45 giây, 20 câu = 15 phút
MOCK_SECONDS_PER_QUESTION = 45


class PracticeSession(Base):
    __tablename__ = "practice_sessions"
    __table_args__ = (
        CheckConstraint(
            "total >= 0 AND correct BETWEEN 0 AND total", name="ck_practice_sessions_counts"
        ),
        Index("ix_practice_sessions_user_id_started_at", "user_id", "started_at"),
        Index(
            "uq_practice_sessions_open",
            "user_id",
            "subject_id",
            unique=True,
            postgresql_where=text("finished_at IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="RESTRICT"))
    # Chỉ có ở kiểm tra chương
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id", ondelete="SET NULL"))
    mode: Mapped[PracticeMode] = mapped_column(
        Enum(PracticeMode, name="practice_mode", values_callable=lambda e: [m.value for m in e]),
        default=PracticeMode.PRACTICE,
        server_default=PracticeMode.PRACTICE.value,
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    total: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    correct: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    # Thi thử: số câu đúng dự đoán từ BKT lúc tạo đề (tổng P(đúng)) và độ lệch chuẩn
    predicted_correct: Mapped[float | None] = mapped_column(Float)
    predicted_sd: Mapped[float | None] = mapped_column(Float)

    # Câu hỏi đã phát cho phiên, theo thứ tự hiển thị. Chỉ nhận câu trả lời cho các câu này.
    session_questions: Mapped[list["PracticeSessionQuestion"]] = relationship(
        order_by="PracticeSessionQuestion.position",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    attempts: Mapped[list["Attempt"]] = relationship(
        back_populates="session",
        order_by="Attempt.answered_at",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    @property
    def deadline_at(self) -> datetime | None:
        """Hạn nộp của bài thi thử; các chế độ khác không giới hạn thời gian."""
        if self.mode != PracticeMode.MOCK or self.started_at is None:
            return None
        return self.started_at + timedelta(seconds=self.total * MOCK_SECONDS_PER_QUESTION)


class PracticeSessionQuestion(Base):
    """Câu hỏi được phát trong một phiên (lưu lại để chấm theo đúng đề đã phát)."""

    __tablename__ = "practice_session_questions"
    __table_args__ = (
        UniqueConstraint(
            "session_id", "position", name="uq_practice_session_questions_session_id_position"
        ),
        CheckConstraint("position >= 1", name="ck_practice_session_questions_position"),
    )

    session_id: Mapped[int] = mapped_column(
        ForeignKey("practice_sessions.id", ondelete="CASCADE"), primary_key=True
    )
    question_id: Mapped[int] = mapped_column(
        ForeignKey("questions.id", ondelete="RESTRICT"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer)


class Attempt(Base):
    """Một lần trả lời một câu hỏi trong một phiên.

    skill_id được lưu lại (dù suy ra được từ question) để truy vấn lịch sử theo kỹ năng
    cho BKT không cần join.
    """

    __tablename__ = "attempts"
    __table_args__ = (
        UniqueConstraint("session_id", "question_id", name="uq_attempts_session_id_question_id"),
        CheckConstraint("time_spent_ms >= 0", name="ck_attempts_time_spent_ms"),
        CheckConstraint("p_mastery_before BETWEEN 0 AND 1", name="ck_attempts_p_mastery_before"),
        CheckConstraint("p_mastery_after BETWEEN 0 AND 1", name="ck_attempts_p_mastery_after"),
        CheckConstraint("predicted_correct BETWEEN 0 AND 1", name="ck_attempts_predicted_correct"),
        Index("ix_attempts_user_id_skill_id", "user_id", "skill_id"),
        Index("ix_attempts_user_id_answered_at", "user_id", "answered_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("practice_sessions.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    question_id: Mapped[int] = mapped_column(ForeignKey("questions.id", ondelete="RESTRICT"))
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="RESTRICT"))
    # null nếu người học bỏ qua câu (khi đó is_correct = false)
    selected_option_id: Mapped[int | None] = mapped_column(
        ForeignKey("question_options.id", ondelete="RESTRICT")
    )
    is_correct: Mapped[bool] = mapped_column(Boolean)
    time_spent_ms: Mapped[int] = mapped_column(Integer)
    # Trả lời nhanh hơn ngưỡng đoán mò (xem app/modules/analytics/flags.py). Lượt này được lưu
    # nhưng không cập nhật BKT và lịch ôn.
    is_rapid_guess: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("false")
    )
    p_mastery_before: Mapped[float | None] = mapped_column(Float)
    p_mastery_after: Mapped[float | None] = mapped_column(Float)
    predicted_correct: Mapped[float | None] = mapped_column(Float)
    answered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    session: Mapped[PracticeSession] = relationship(back_populates="attempts")
