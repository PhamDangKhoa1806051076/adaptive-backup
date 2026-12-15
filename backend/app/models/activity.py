"""Nhóm 4: hoạt động và hành vi, nguồn dữ liệu để dựng hồ sơ người học.

attempts và learning_events chỉ thêm, không sửa.
"""

from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import check_in, created_at_column, updated_at_column

PRACTICE_MODES = ("lesson_exercise", "practice", "unit_test", "mock", "placement")
SESSION_ORIGINS = ("ai_plan", "self")
END_REASONS = ("submitted", "abandoned", "timeout")
COMPLETED_VIA = ("video", "manual")
EVENT_TYPES = (
    "open",
    "play",
    "pause",
    "seek",
    "ended",
    "complete",
    "idle_start",
    "idle_end",
    "focus_lost",
    "focus_back",
    "hint_open",
    "tutor_ask",
    "session_start",
    "session_end",
)


class LearnerGoal(Base):
    __tablename__ = "learner_goals"
    __table_args__ = (
        UniqueConstraint("user_id", "course_id", name="uq_learner_goals_user_id_course_id"),
        CheckConstraint("target_percent BETWEEN 1 AND 100", name="ck_learner_goals_target"),
        CheckConstraint("daily_minutes BETWEEN 5 AND 240", name="ck_learner_goals_daily_minutes"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="RESTRICT"))
    target_percent: Mapped[int] = mapped_column(SmallInteger)
    exam_date: Mapped[date | None] = mapped_column(Date)
    daily_minutes: Mapped[int] = mapped_column(SmallInteger)
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class PracticeSession(Base):
    """Mỗi lần làm bài: bài tập trong bài, luyện tập, kiểm tra chương, thi thử, đầu vào."""

    __tablename__ = "practice_sessions"
    __table_args__ = (
        CheckConstraint(
            "total >= 0 AND correct BETWEEN 0 AND total", name="ck_practice_sessions_counts"
        ),
        CheckConstraint("active_sec >= 0", name="ck_practice_sessions_active_sec"),
        check_in("mode", PRACTICE_MODES, "ck_practice_sessions_mode"),
        check_in("origin", SESSION_ORIGINS, "ck_practice_sessions_origin"),
        check_in("end_reason", END_REASONS, "ck_practice_sessions_end_reason", nullable=True),
        CheckConstraint(
            "(finished_at IS NULL) = (end_reason IS NULL)", name="ck_practice_sessions_finished"
        ),
        Index("ix_practice_sessions_user_id_started_at", "user_id", "started_at"),
        # Mỗi người chỉ một phiên đang mở trong một khóa
        Index(
            "uq_practice_sessions_open",
            "user_id",
            "course_id",
            unique=True,
            postgresql_where=text("finished_at IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="RESTRICT"))
    # Kiểm tra chương
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id", ondelete="RESTRICT"))
    # Bài tập trong bài
    lesson_id: Mapped[int | None] = mapped_column(ForeignKey("lessons.id", ondelete="RESTRICT"))
    mode: Mapped[str] = mapped_column(Text)
    # Theo đề xuất AI hay tự chọn, để so hiệu quả cá nhân hóa
    origin: Mapped[str] = mapped_column(Text, default="self", server_default=text("'self'"))
    # Việc trong kế hoạch mà phiên này thực hiện
    plan_item_id: Mapped[int | None] = mapped_column(
        ForeignKey("plan_items.id", ondelete="SET NULL")
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_reason: Mapped[str | None] = mapped_column(Text)
    total: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    correct: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    # Thời gian tập trung thật (giây), đã trừ treo màn hình
    active_sec: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    created_at: Mapped[datetime] = created_at_column()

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


class PracticeSessionQuestion(Base):
    """Câu đã phát cho phiên, theo thứ tự hiển thị; chỉ nhận câu trả lời cho các câu này."""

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
    """Một lượt trả lời. skill_id lưu sẵn để thống kê theo kỹ năng không cần join."""

    __tablename__ = "attempts"
    __table_args__ = (
        UniqueConstraint("session_id", "question_id", name="uq_attempts_session_id_question_id"),
        CheckConstraint("time_spent_ms >= 0", name="ck_attempts_time_spent_ms"),
        CheckConstraint("answer_changes >= 0", name="ck_attempts_answer_changes"),
        Index("ix_attempts_user_id_skill_id", "user_id", "skill_id"),
        Index("ix_attempts_user_id_answered_at", "user_id", "answered_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("practice_sessions.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    question_id: Mapped[int] = mapped_column(ForeignKey("questions.id", ondelete="RESTRICT"))
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="RESTRICT"))
    # null nếu bỏ qua câu (khi đó is_correct = false)
    selected_option_id: Mapped[int | None] = mapped_column(
        ForeignKey("question_options.id", ondelete="RESTRICT")
    )
    is_correct: Mapped[bool] = mapped_column(Boolean)
    time_spent_ms: Mapped[int] = mapped_column(Integer)
    answer_changes: Mapped[int] = mapped_column(SmallInteger, default=0, server_default=text("0"))
    used_hint: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    # Nhanh hơn ngưỡng đoán mò: vẫn lưu nhưng bị loại khi thống kê
    is_rapid_guess: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("false")
    )
    answered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    created_at: Mapped[datetime] = created_at_column()

    session: Mapped[PracticeSession] = relationship(back_populates="attempts")


class LessonProgress(Base):
    """Tiến độ của một người học trên một bài, một dòng cho mỗi (người học, bài)."""

    __tablename__ = "lesson_progress"
    __table_args__ = (
        UniqueConstraint("user_id", "lesson_id", name="uq_lesson_progress_user_id_lesson_id"),
        CheckConstraint(
            "watched_sec >= 0 AND last_position_sec >= 0", name="ck_lesson_progress_seconds"
        ),
        check_in("completed_via", COMPLETED_VIA, "ck_lesson_progress_completed_via", True),
        CheckConstraint(
            "(completed_at IS NULL) = (completed_via IS NULL)",
            name="ck_lesson_progress_completed",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="RESTRICT"))
    # Vị trí xa nhất đã xem tới (giây), chỉ tăng
    watched_sec: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    # Vị trí lần cuối, để xem tiếp
    last_position_sec: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_via: Mapped[str | None] = mapped_column(Text)
    first_opened_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class LearningEvent(Base):
    """Nhật ký mọi thao tác, chỉ thêm. payload chứa dữ liệu phụ, thêm trường không cần migration."""

    __tablename__ = "learning_events"
    __table_args__ = (
        CheckConstraint("position_sec >= 0", name="ck_learning_events_position_sec"),
        check_in("type", EVENT_TYPES, "ck_learning_events_type"),
        Index("ix_learning_events_user_id_created_at", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="RESTRICT"))
    type: Mapped[str] = mapped_column(Text)
    lesson_id: Mapped[int | None] = mapped_column(ForeignKey("lessons.id", ondelete="RESTRICT"))
    session_id: Mapped[int | None] = mapped_column(
        ForeignKey("practice_sessions.id", ondelete="CASCADE")
    )
    question_id: Mapped[int | None] = mapped_column(ForeignKey("questions.id", ondelete="RESTRICT"))
    # Vị trí trong video lúc xảy ra sự kiện
    position_sec: Mapped[int | None] = mapped_column(Integer)
    payload: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = created_at_column()
