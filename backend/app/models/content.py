"""Nhóm 2: nội dung khóa học.

Cấu trúc: khóa → chương → bài. Kỹ năng thuộc khóa (không thuộc chương); bài gắn kỹ năng qua
lesson_skills, câu hỏi gắn một kỹ năng. Nội dung đã có người học thì ẩn (status) thay vì xóa.
Không có logic riêng của môn nào: mỗi khóa tự khai báo kỹ năng, bài và câu hỏi của mình.
"""

from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import check_in, created_at_column, updated_at_column

COURSE_STATUSES = ("draft", "published", "hidden")
CONTENT_STATUSES = ("draft", "active", "hidden")
QUESTION_TYPES = ("single_choice",)  # sau thêm sql_query, code…
QUESTION_SOURCES = ("manual", "ai_generated")
VIDEO_PROVIDERS = ("youtube",)
OPTION_LABELS = ("A", "B", "C", "D")


class Course(Base):
    __tablename__ = "courses"
    __table_args__ = (check_in("status", COURSE_STATUSES, "ck_courses_status"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(50), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="draft", server_default=text("'draft'"))
    # Cấu hình riêng của khóa (modules/content/course_config.py); {} là dùng mặc định
    config: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = created_at_column()

    units: Mapped[list["Unit"]] = relationship(back_populates="course", order_by="Unit.position")
    skills: Mapped[list["Skill"]] = relationship(back_populates="course", order_by="Skill.position")


class Unit(Base):
    """Chương của khóa."""

    __tablename__ = "units"
    __table_args__ = (
        UniqueConstraint("course_id", "code", name="uq_units_course_id_code"),
        UniqueConstraint("course_id", "position", name="uq_units_course_id_position"),
        CheckConstraint("position >= 1", name="ck_units_position"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    code: Mapped[str] = mapped_column(String(50))
    title: Mapped[str] = mapped_column(String(200))
    position: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = created_at_column()

    course: Mapped[Course] = relationship(back_populates="units")
    lessons: Mapped[list["Lesson"]] = relationship(
        back_populates="unit", order_by="Lesson.position"
    )


class Skill(Base):
    """Kỹ năng của khóa. description là phần AI đọc để hiểu kỹ năng này là gì."""

    __tablename__ = "skills"
    __table_args__ = (
        UniqueConstraint("course_id", "code", name="uq_skills_course_id_code"),
        CheckConstraint("position >= 1", name="ck_skills_position"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    code: Mapped[str] = mapped_column(String(50))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = created_at_column()

    course: Mapped[Course] = relationship(back_populates="skills")


class SkillPrerequisite(Base):
    """skill_id cần học sau prerequisite_id. Hai kỹ năng cùng khóa (script nạp kiểm tra)."""

    __tablename__ = "skill_prerequisites"
    __table_args__ = (
        CheckConstraint("skill_id <> prerequisite_id", name="ck_skill_prerequisites_not_self"),
        Index("ix_skill_prerequisites_prerequisite_id", "prerequisite_id"),
    )

    skill_id: Mapped[int] = mapped_column(
        ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True
    )
    prerequisite_id: Mapped[int] = mapped_column(
        ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True
    )


class Lesson(Base):
    """Bài học thuộc một chương: văn bản markdown, có thể kèm một video nhúng.

    Bốn cột video cùng NULL (bài chỉ có chữ) hoặc cùng có giá trị.
    """

    __tablename__ = "lessons"
    __table_args__ = (
        CheckConstraint("position >= 1", name="ck_lessons_position"),
        CheckConstraint("est_minutes > 0", name="ck_lessons_est_minutes"),
        check_in("status", CONTENT_STATUSES, "ck_lessons_status"),
        check_in("video_provider", VIDEO_PROVIDERS, "ck_lessons_video_provider", nullable=True),
        CheckConstraint(
            "(video_provider IS NULL AND video_id IS NULL AND video_source IS NULL "
            "AND duration_sec IS NULL) OR (video_provider IS NOT NULL AND video_id IS NOT NULL "
            "AND video_source IS NOT NULL AND duration_sec > 0)",
            name="ck_lessons_video",
        ),
        # Chỉ bài đang dùng giữ chỗ thứ tự; bài đã ẩn không chặn vị trí của bài mới
        Index(
            "uq_lessons_unit_id_position_active",
            "unit_id",
            "position",
            unique=True,
            postgresql_where=text("status <> 'hidden'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="RESTRICT"))
    # Mã ổn định để script nạp cập nhật, vd "toeic_pos_noun_01"
    code: Mapped[str] = mapped_column(String(50), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    position: Mapped[int] = mapped_column(SmallInteger)
    body: Mapped[str] = mapped_column(Text)
    video_provider: Mapped[str | None] = mapped_column(Text)
    video_id: Mapped[str | None] = mapped_column(String(100))
    video_source: Mapped[str | None] = mapped_column(String(300))
    duration_sec: Mapped[int | None] = mapped_column(Integer)
    # Thời lượng học dự kiến (phút), AI dùng để xếp kế hoạch vừa quỹ thời gian
    est_minutes: Mapped[int] = mapped_column(SmallInteger)
    status: Mapped[str] = mapped_column(Text, default="active", server_default=text("'active'"))
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()

    unit: Mapped[Unit] = relationship(back_populates="lessons")
    skills: Mapped[list[Skill]] = relationship(secondary="lesson_skills", order_by="Skill.position")


class LessonSkill(Base):
    """Bài dạy kỹ năng nào (một bài có thể dạy nhiều kỹ năng)."""

    __tablename__ = "lesson_skills"
    __table_args__ = (Index("ix_lesson_skills_skill_id", "skill_id"),)

    lesson_id: Mapped[int] = mapped_column(
        ForeignKey("lessons.id", ondelete="CASCADE"), primary_key=True
    )
    skill_id: Mapped[int] = mapped_column(
        ForeignKey("skills.id", ondelete="RESTRICT"), primary_key=True
    )


class Passage(Base):
    """Đoạn văn dùng chung cho nhiều câu hỏi (vd TOEIC Part 6)."""

    __tablename__ = "passages"
    __table_args__ = (UniqueConstraint("course_id", "code", name="uq_passages_course_id_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="RESTRICT"))
    code: Mapped[str] = mapped_column(String(50))
    content: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = created_at_column()


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (
        CheckConstraint("difficulty BETWEEN 1 AND 3", name="ck_questions_difficulty"),
        check_in("type", QUESTION_TYPES, "ck_questions_type"),
        check_in("source", QUESTION_SOURCES, "ck_questions_source"),
        check_in("status", CONTENT_STATUSES, "ck_questions_status"),
        Index("ix_questions_skill_id_status", "skill_id", "status"),
        Index("ix_questions_course_id", "course_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="RESTRICT"))
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="RESTRICT"))
    # Câu thuộc bài tập trong bài nào; null với câu chỉ dùng khi luyện tập, kiểm tra
    lesson_id: Mapped[int | None] = mapped_column(
        ForeignKey("lessons.id", ondelete="RESTRICT"), index=True
    )
    passage_id: Mapped[int | None] = mapped_column(
        ForeignKey("passages.id", ondelete="RESTRICT"), index=True
    )
    # Mã ổn định để script nạp cập nhật, vd "p5_noun_001"
    code: Mapped[str] = mapped_column(String(50), unique=True)
    type: Mapped[str] = mapped_column(
        Text, default="single_choice", server_default=text("'single_choice'")
    )
    content: Mapped[str] = mapped_column(Text)
    difficulty: Mapped[int] = mapped_column(SmallInteger)
    # Lời giải chuẩn
    explanation: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text, default="manual", server_default=text("'manual'"))
    # Câu AI sinh vào draft, giảng viên duyệt mới active
    status: Mapped[str] = mapped_column(Text, default="active", server_default=text("'active'"))
    created_at: Mapped[datetime] = created_at_column()

    skill: Mapped[Skill] = relationship()
    passage: Mapped[Passage | None] = relationship()
    options: Mapped[list["QuestionOption"]] = relationship(
        back_populates="question",
        order_by="QuestionOption.label",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class QuestionOption(Base):
    __tablename__ = "question_options"
    __table_args__ = (
        UniqueConstraint("question_id", "label", name="uq_question_options_question_id_label"),
        check_in("label", OPTION_LABELS, "ck_question_options_label"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    question_id: Mapped[int] = mapped_column(ForeignKey("questions.id", ondelete="CASCADE"))
    label: Mapped[str] = mapped_column(String(1))
    content: Mapped[str] = mapped_column(Text)
    is_correct: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    # Vì sao đúng hoặc sai; với phương án nhiễu là lỗi tư duy khiến người học chọn nó
    rationale: Mapped[str] = mapped_column(Text)
    # Mã lỗi tư duy của phương án sai (danh mục ở courses.config); chưa gắn thì null
    error_code: Mapped[str | None] = mapped_column(String(50))

    question: Mapped[Question] = relationship(back_populates="options")
