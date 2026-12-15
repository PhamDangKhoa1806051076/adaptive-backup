"""Nhóm 5: kết quả AI và nhật ký.

Mọi lần gọi AI có một dòng ai_runs; kết quả đã qua hậu kiểm tách ra các bảng riêng để màn hình
đọc nhanh và để đánh giá. Tất cả chỉ thêm; bản hiện tại là bản mới nhất.
"""

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import check_in, created_at_column

AI_TASKS = (
    "behavior",
    "mastery",
    "plan",
    "explain",
    "tutor",
    "session_review",
    "class_summary",
    "generate_question",
)
AI_RUN_STATUSES = ("queued", "running", "ok", "fixed", "fallback", "failed")
INSIGHT_KINDS = (
    "cramming",
    "rushing",
    "guessing",
    "abandoning",
    "skipping_video",
    "irregular",
    "distracted",
    "slow_pace",
    "inactive",
    "other",
)
SEVERITIES = ("low", "medium", "high")
INSIGHT_FEEDBACKS = ("agree", "disagree")
# Lý do chọn sẵn khi người học phản hồi; chỉ mã này được đưa cho AI đọc
FEEDBACK_REASONS = ("not_true", "already_fixed", "special_reason", "unclear")
MASTERY_LEVELS = ("not_started", "attempted", "familiar", "proficient", "mastered")
CONFIDENCES = ("low", "medium", "high", "insufficient_data")
MAIN_ERRORS = ("misconception", "careless", "guessing", "none")
PREDICTION_SCOPES = ("next_practice", "unit_test", "mock")
PLAN_ITEM_KINDS = ("new_lesson", "practice", "review", "unit_test", "mock")
PLAN_ITEM_STATUSES = ("todo", "done", "skipped")
FEEDBACK_KINDS = ("wrong_answer", "session_review", "class_summary")
TUTOR_ROLES = ("learner", "assistant")


class AiRun(Base):
    """Nhật ký gọi AI, đồng thời là hàng đợi chạy nền."""

    __tablename__ = "ai_runs"
    __table_args__ = (
        check_in("task", AI_TASKS, "ck_ai_runs_task"),
        check_in("status", AI_RUN_STATUSES, "ck_ai_runs_status"),
        CheckConstraint("retries >= 0", name="ck_ai_runs_retries"),
        Index("ix_ai_runs_user_id_task_created_at", "user_id", "task", "created_at"),
        # Nộp nhiều bài liên tiếp thì chỉ một việc chờ; việc chờ được phép nối sau việc đang chạy
        Index(
            "uq_ai_runs_queued",
            "user_id",
            "course_id",
            "task",
            unique=True,
            postgresql_where=text("status = 'queued'"),
        ),
        # và không bao giờ chạy hai việc cùng loại song song
        Index(
            "uq_ai_runs_running",
            "user_id",
            "course_id",
            "task",
            unique=True,
            postgresql_where=text("status = 'running'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # null với tóm tắt lớp
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # null với chat theo mục tiêu (nhiều môn)
    course_id: Mapped[int | None] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    task: Mapped[str] = mapped_column(Text)
    # session_end, test_submit, user_click, teacher_open…
    trigger: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="queued", server_default=text("'queued'"))
    model: Mapped[str | None] = mapped_column(String(100))
    prompt_version: Mapped[str | None] = mapped_column(String(50))
    input: Mapped[dict | None] = mapped_column(JSONB)
    output: Mapped[dict | None] = mapped_column(JSONB)
    chunk_ids: Mapped[list[int] | None] = mapped_column(ARRAY(Integer))
    errors: Mapped[list | None] = mapped_column(JSONB)
    retries: Mapped[int] = mapped_column(SmallInteger, default=0, server_default=text("0"))
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_at_column()


class BehaviorInsight(Base):
    """Nhận định hành vi, mỗi nhận định một dòng."""

    __tablename__ = "behavior_insights"
    __table_args__ = (
        check_in("kind", INSIGHT_KINDS, "ck_behavior_insights_kind"),
        check_in("severity", SEVERITIES, "ck_behavior_insights_severity"),
        check_in("user_feedback", INSIGHT_FEEDBACKS, "ck_behavior_insights_user_feedback", True),
        check_in(
            "feedback_reason_code", FEEDBACK_REASONS, "ck_behavior_insights_feedback_reason", True
        ),
        Index("ix_behavior_insights_user_id_course_id", "user_id", "course_id"),
        Index("ix_behavior_insights_run_id", "run_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("ai_runs.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    # Giảng viên xếp học viên cần chú ý theo cột này
    severity: Mapped[str] = mapped_column(Text)
    summary: Mapped[str] = mapped_column(Text)
    # Nguyên nhân có thể và điều bị ảnh hưởng (kỹ năng, mục tiêu)
    cause: Mapped[str | None] = mapped_column(Text)
    impact: Mapped[str | None] = mapped_column(Text)
    suggestion: Mapped[str | None] = mapped_column(Text)
    # Chỉ số và giá trị AI dựa vào
    evidence: Mapped[dict] = mapped_column(JSONB)
    # Ý kiến của người học (không phải kết quả AI) nên được sửa tại chỗ; ghi chú tự do chỉ để người
    # xem, không đưa vào prompt
    user_feedback: Mapped[str | None] = mapped_column(Text)
    feedback_reason_code: Mapped[str | None] = mapped_column(Text)
    feedback_note: Mapped[str | None] = mapped_column(String(200))
    feedback_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_at_column()


class SkillAssessment(Base):
    """Đánh giá năng lực một kỹ năng."""

    __tablename__ = "skill_assessments"
    __table_args__ = (
        check_in("level", MASTERY_LEVELS, "ck_skill_assessments_level"),
        check_in("confidence", CONFIDENCES, "ck_skill_assessments_confidence"),
        check_in("main_error", MAIN_ERRORS, "ck_skill_assessments_main_error"),
        Index(
            "ix_skill_assessments_user_id_skill_id_created_at",
            "user_id",
            "skill_id",
            text("created_at DESC"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("ai_runs.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="CASCADE"))
    level: Mapped[str] = mapped_column(Text)
    confidence: Mapped[str] = mapped_column(Text)
    main_error: Mapped[str] = mapped_column(Text)
    reason: Mapped[str] = mapped_column(Text)
    evidence: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = created_at_column()


class ScorePrediction(Base):
    """Dự đoán kết quả (khoảng % đúng); đối chiếu với kết quả thật để đo độ chính xác."""

    __tablename__ = "score_predictions"
    __table_args__ = (
        check_in("scope", PREDICTION_SCOPES, "ck_score_predictions_scope"),
        CheckConstraint(
            "predicted_low BETWEEN 0 AND 100 AND predicted_high BETWEEN predicted_low AND 100",
            name="ck_score_predictions_range",
        ),
        CheckConstraint(
            "actual_percent IS NULL OR actual_percent BETWEEN 0 AND 100",
            name="ck_score_predictions_actual",
        ),
        Index("ix_score_predictions_user_id_course_id", "user_id", "course_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("ai_runs.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    scope: Mapped[str] = mapped_column(Text)
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"))
    predicted_low: Mapped[int] = mapped_column(SmallInteger)
    predicted_high: Mapped[int] = mapped_column(SmallInteger)
    reason: Mapped[str] = mapped_column(Text)
    # Phiên thật dùng để đối chiếu, gắn khi phiên đó nộp
    target_session_id: Mapped[int | None] = mapped_column(
        ForeignKey("practice_sessions.id", ondelete="SET NULL")
    )
    actual_percent: Mapped[int | None] = mapped_column(SmallInteger)
    created_at: Mapped[datetime] = created_at_column()


class LearningPlan(Base):
    """Lộ trình; mỗi lần AI xếp lại là một phiên bản mới (lịch sử thay đổi lộ trình)."""

    __tablename__ = "learning_plans"
    __table_args__ = (
        CheckConstraint("version >= 1", name="ck_learning_plans_version"),
        Index(
            "uq_learning_plans_current",
            "user_id",
            "course_id",
            unique=True,
            postgresql_where=text("is_current"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("ai_runs.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(Integer)
    is_current: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    on_track: Mapped[bool | None] = mapped_column(Boolean)
    summary: Mapped[str] = mapped_column(Text)
    # Mỗi bài: continue, skip_mastered, review_urgent, extra_practice + lý do
    lesson_states: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[datetime] = created_at_column()


class PlanItem(Base):
    """Việc cụ thể trong lộ trình."""

    __tablename__ = "plan_items"
    __table_args__ = (
        check_in("kind", PLAN_ITEM_KINDS, "ck_plan_items_kind"),
        check_in("status", PLAN_ITEM_STATUSES, "ck_plan_items_status"),
        CheckConstraint("minutes > 0", name="ck_plan_items_minutes"),
        CheckConstraint(
            "difficulty IS NULL OR difficulty BETWEEN 1 AND 3", name="ck_plan_items_difficulty"
        ),
        Index("ix_plan_items_plan_id_day", "plan_id", "day"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("learning_plans.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    position: Mapped[int] = mapped_column(SmallInteger)
    kind: Mapped[str] = mapped_column(Text)
    lesson_id: Mapped[int | None] = mapped_column(ForeignKey("lessons.id", ondelete="RESTRICT"))
    skill_id: Mapped[int | None] = mapped_column(ForeignKey("skills.id", ondelete="RESTRICT"))
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id", ondelete="RESTRICT"))
    difficulty: Mapped[int | None] = mapped_column(SmallInteger)
    minutes: Mapped[int] = mapped_column(SmallInteger)
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="todo", server_default=text("'todo'"))
    created_at: Mapped[datetime] = created_at_column()


class AiFeedback(Base):
    """Văn bản AI viết cho người đọc: giải thích câu sai, nhận xét phiên, tóm tắt lớp."""

    __tablename__ = "ai_feedback"
    __table_args__ = (check_in("kind", FEEDBACK_KINDS, "ck_ai_feedback_kind"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("ai_runs.id", ondelete="CASCADE"))
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    attempt_id: Mapped[int | None] = mapped_column(
        ForeignKey("attempts.id", ondelete="CASCADE"), index=True
    )
    session_id: Mapped[int | None] = mapped_column(
        ForeignKey("practice_sessions.id", ondelete="CASCADE"), index=True
    )
    content: Mapped[str] = mapped_column(Text)
    # Đoạn tri thức và vị trí đã trích
    citations: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"))
    created_at: Mapped[datetime] = created_at_column()


class TutorMessage(Base):
    """Hỏi đáp với gia sư, gộp theo bài (trang bài học), theo mục tiêu (trang Định hướng) hoặc
    tư vấn học vụ (trang Tư vấn, không bài không mục tiêu)."""

    __tablename__ = "tutor_messages"
    __table_args__ = (
        check_in("role", TUTOR_ROLES, "ck_tutor_messages_role"),
        # Cả hai null: hỏi cố vấn học vụ (trang Tư vấn)
        CheckConstraint("num_nonnulls(lesson_id, track_id) <= 1", name="ck_tutor_messages_scope"),
        Index("ix_tutor_messages_user_id_lesson_id", "user_id", "lesson_id"),
        Index("ix_tutor_messages_user_id_track_id", "user_id", "track_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    lesson_id: Mapped[int | None] = mapped_column(ForeignKey("lessons.id", ondelete="RESTRICT"))
    track_id: Mapped[int | None] = mapped_column(ForeignKey("tracks.id", ondelete="CASCADE"))
    role: Mapped[str] = mapped_column(Text)
    content: Mapped[str] = mapped_column(Text)
    citations: Mapped[list | None] = mapped_column(JSONB)
    # null với tin của người học
    run_id: Mapped[int | None] = mapped_column(ForeignKey("ai_runs.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = created_at_column()
