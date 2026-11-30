"""Nhóm 6: định hướng đa môn (Tầng 1) — mục tiêu chuyên ngành/vai trò, tiên quyết liên môn.

Lõi học sâu từng khóa (Tầng 2) không đổi; các bảng này chỉ đọc tiến độ của nó để xếp môn
gần hay xa mục tiêu người học chọn.
"""

from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import check_in, created_at_column, updated_at_column

TRACK_KINDS = ("major", "career")
TRACK_STATUSES = ("draft", "published", "hidden")
IMPORTANCES = ("core", "important", "elective", "optional")
IMPORTANCE_WEIGHTS = {"core": 1.0, "important": 0.65, "elective": 0.25, "optional": 0.05}
BACKGROUND_STATUSES = ("self_known", "placement_passed")
ADVICE_SOURCES = ("ai", "fallback")


class Track(Base):
    """Một mục tiêu định hướng: chuyên ngành đại học (major) hoặc vai trò nghề nghiệp (career)."""

    __tablename__ = "tracks"
    __table_args__ = (
        check_in("kind", TRACK_KINDS, "ck_tracks_kind"),
        check_in("status", TRACK_STATUSES, "ck_tracks_status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(50), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    skill_vector: Mapped[list] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    position: Mapped[int] = mapped_column(SmallInteger, default=1, server_default=text("1"))
    status: Mapped[str] = mapped_column(
        Text, default="published", server_default=text("'published'")
    )
    created_at: Mapped[datetime] = created_at_column()


class TrackCourse(Base):
    """Môn học thuộc một mục tiêu, kèm mức quan trọng và vector năng lực của môn."""

    __tablename__ = "track_courses"
    __table_args__ = (
        check_in("importance", IMPORTANCES, "ck_track_courses_importance"),
        CheckConstraint("weight >= 0 AND weight <= 1", name="ck_track_courses_weight"),
    )

    track_id: Mapped[int] = mapped_column(
        ForeignKey("tracks.id", ondelete="CASCADE"), primary_key=True
    )
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), primary_key=True
    )
    subject_code: Mapped[str] = mapped_column(String(30))
    importance: Mapped[str] = mapped_column(Text)
    weight: Mapped[float] = mapped_column(Float)
    course_vector: Mapped[list] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    position: Mapped[int] = mapped_column(SmallInteger, default=1, server_default=text("1"))
    reason: Mapped[str] = mapped_column(Text)


class CoursePrerequisite(Base):
    """Môn tiên quyết liên môn: phải vững prerequisite_course trước khi học course."""

    __tablename__ = "course_prerequisites"
    __table_args__ = (
        CheckConstraint(
            "min_mastery_ratio > 0 AND min_mastery_ratio <= 1",
            name="ck_course_prerequisites_min_mastery_ratio",
        ),
        CheckConstraint(
            "course_id <> prerequisite_course_id", name="ck_course_prerequisites_not_self"
        ),
    )

    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), primary_key=True
    )
    prerequisite_course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), primary_key=True
    )
    min_mastery_ratio: Mapped[float] = mapped_column(Float, default=0.7, server_default=text("0.7"))


class UserTrack(Base):
    """Mục tiêu người học đang theo (mỗi người một mục tiêu chính)."""

    __tablename__ = "user_tracks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    track_id: Mapped[int] = mapped_column(ForeignKey("tracks.id", ondelete="RESTRICT"))
    updated_at: Mapped[datetime] = updated_at_column()


class UserCourseBackground(Base):
    """Người học tự đánh dấu đã nắm nền tảng một môn (coi như đã vững để mở khóa môn sau)."""

    __tablename__ = "user_course_background"
    __table_args__ = (check_in("status", BACKGROUND_STATUSES, "ck_user_course_background_status"),)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), primary_key=True
    )
    status: Mapped[str] = mapped_column(
        Text, default="self_known", server_default=text("'self_known'")
    )
    updated_at: Mapped[datetime] = updated_at_column()


class TrackAdvice(Base):
    """Lời khuyên cấp chương trình đã sinh, cache theo dấu vân tay dữ liệu người học."""

    __tablename__ = "track_advices"
    __table_args__ = (
        check_in("source", ADVICE_SOURCES, "ck_track_advices_source"),
        Index(
            "ix_track_advices_user_track_created",
            "user_id",
            "track_id",
            text("created_at DESC"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    track_id: Mapped[int] = mapped_column(ForeignKey("tracks.id", ondelete="CASCADE"))
    fingerprint: Mapped[str] = mapped_column(String(64))
    source: Mapped[str] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(String(100))
    content: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = created_at_column()
