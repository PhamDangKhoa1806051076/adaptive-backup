"""Nội dung học: môn học, kỹ năng, câu hỏi và phương án trả lời.

Không chứa logic riêng của TOEIC: mỗi môn (subject) tự khai báo kỹ năng và câu hỏi của mình.
"""

import enum
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class QuestionType(enum.StrEnum):
    SINGLE_CHOICE = "single_choice"


class Subject(Base):
    __tablename__ = "subjects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(50), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)

    skills: Mapped[list["Skill"]] = relationship(back_populates="subject", order_by="Skill.id")
    units: Mapped[list["Unit"]] = relationship(back_populates="subject", order_by="Unit.position")


class Unit(Base):
    """Chương của một môn: gom các kỹ năng theo thứ tự học, có bài kiểm tra chương."""

    __tablename__ = "units"
    __table_args__ = (
        UniqueConstraint("subject_id", "code", name="uq_units_subject_id_code"),
        CheckConstraint("position >= 1", name="ck_units_position"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"))
    code: Mapped[str] = mapped_column(String(50))
    title: Mapped[str] = mapped_column(String(200))
    short_title: Mapped[str] = mapped_column(String(100))
    position: Mapped[int] = mapped_column(Integer)

    subject: Mapped[Subject] = relationship(back_populates="units")
    skills: Mapped[list["Skill"]] = relationship(back_populates="unit", order_by="Skill.position")


class Skill(Base):
    """Kỹ năng con của một môn, kèm 4 tham số BKT khởi tạo."""

    __tablename__ = "skills"
    __table_args__ = (
        UniqueConstraint("subject_id", "code", name="uq_skills_subject_id_code"),
        CheckConstraint(
            "p_init BETWEEN 0 AND 1 AND p_learn BETWEEN 0 AND 1 "
            "AND p_guess BETWEEN 0 AND 1 AND p_slip BETWEEN 0 AND 1",
            name="ck_skills_bkt_probabilities",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"))
    code: Mapped[str] = mapped_column(String(50))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    p_init: Mapped[float] = mapped_column(Float, default=0.2, server_default=text("0.2"))
    p_learn: Mapped[float] = mapped_column(Float, default=0.15, server_default=text("0.15"))
    p_guess: Mapped[float] = mapped_column(Float, default=0.2, server_default=text("0.2"))
    p_slip: Mapped[float] = mapped_column(Float, default=0.1, server_default=text("0.1"))
    # Chương chứa kỹ năng và thứ tự trong chương (null = chưa xếp chương)
    unit_id: Mapped[int | None] = mapped_column(
        ForeignKey("units.id", ondelete="SET NULL"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))

    subject: Mapped[Subject] = relationship(back_populates="skills")
    unit: Mapped["Unit | None"] = relationship(back_populates="skills")
    questions: Mapped[list["Question"]] = relationship(back_populates="skill")


class Passage(Base):
    """Đoạn văn dùng chung cho nhiều câu hỏi (vd TOEIC Part 6)."""

    __tablename__ = "passages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(50), unique=True)
    content: Mapped[str] = mapped_column(Text)

    questions: Mapped[list["Question"]] = relationship(back_populates="passage")


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (
        CheckConstraint("difficulty BETWEEN 1 AND 3", name="ck_questions_difficulty"),
        Index("ix_questions_skill_id_is_active", "skill_id", "is_active"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Mã ổn định để script seed upsert, vd "p5_noun_001"
    code: Mapped[str] = mapped_column(String(50), unique=True)
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="RESTRICT"))
    # Đoạn văn dùng chung cho nhiều câu (vd TOEIC Part 6); null với câu đứng riêng
    passage_id: Mapped[int | None] = mapped_column(
        ForeignKey("passages.id", ondelete="RESTRICT"), index=True
    )
    type: Mapped[QuestionType] = mapped_column(
        Enum(QuestionType, name="question_type", values_callable=lambda e: [m.value for m in e]),
        default=QuestionType.SINGLE_CHOICE,
        server_default=QuestionType.SINGLE_CHOICE.value,
    )
    content: Mapped[str] = mapped_column(Text)
    difficulty: Mapped[int] = mapped_column(SmallInteger)
    explanation: Mapped[str] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    skill: Mapped[Skill] = relationship(back_populates="questions")
    passage: Mapped[Passage | None] = relationship(back_populates="questions")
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
        CheckConstraint("label IN ('A', 'B', 'C', 'D')", name="ck_question_options_label"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    question_id: Mapped[int] = mapped_column(ForeignKey("questions.id", ondelete="CASCADE"))
    label: Mapped[str] = mapped_column(String(1))
    content: Mapped[str] = mapped_column(Text)
    is_correct: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    # Giải thích ngắn vì sao phương án này đúng/sai (hiển thị khi người học chọn nó)
    rationale: Mapped[str | None] = mapped_column(Text)

    question: Mapped[Question] = relationship(back_populates="options")
