"""Học bài: kỹ năng tiên quyết, bài giảng, tiến độ xem bài và nhật ký sự kiện học.

Xem bài giảng không cập nhật BKT: BKT chỉ học từ lượt trả lời câu hỏi (attempts).
"""

import enum
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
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
from app.models.content import Skill


def _enum_values(e: type[enum.Enum]) -> list[str]:
    return [m.value for m in e]


class VideoProvider(enum.StrEnum):
    YOUTUBE = "youtube"
    # Sau này: UPLOAD = "upload" (video tự quay), thêm bằng ALTER TYPE ... ADD VALUE


class CompletedVia(enum.StrEnum):
    VIDEO = "video"  # xem đủ 80% thời lượng video
    MANUAL = "manual"  # người học tự bấm "Đã học xong"


class LearningEventType(enum.StrEnum):
    OPEN = "open"
    PLAY = "play"
    PAUSE = "pause"
    SEEK = "seek"
    ENDED = "ended"
    COMPLETE = "complete"


class SkillPrerequisite(Base):
    """skill_id cần học sau prerequisite_id. Hai kỹ năng phải cùng môn (seed kiểm tra)."""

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
    """Bài giảng của một kỹ năng: văn bản markdown, có thể kèm một video nhúng.

    Bốn cột video cùng NULL (bài chỉ có chữ) hoặc cùng có giá trị.
    """

    __tablename__ = "lessons"
    __table_args__ = (
        CheckConstraint("position >= 1", name="ck_lessons_position"),
        CheckConstraint(
            "(video_provider IS NULL AND video_id IS NULL AND video_source IS NULL "
            "AND duration_sec IS NULL) OR (video_provider IS NOT NULL AND video_id IS NOT NULL "
            "AND video_source IS NOT NULL AND duration_sec > 0)",
            name="ck_lessons_video",
        ),
        # Chỉ bài đang dùng mới giữ chỗ thứ tự; bài đã tắt không chặn vị trí của bài mới
        Index(
            "uq_lessons_skill_id_position_active",
            "skill_id",
            "position",
            unique=True,
            postgresql_where=text("is_active"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Mã ổn định để script seed upsert, vd "pos_noun_01"
    code: Mapped[str] = mapped_column(String(50), unique=True)
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="RESTRICT"))
    title: Mapped[str] = mapped_column(String(200))
    # Thứ tự trong kỹ năng, bắt đầu từ 1
    position: Mapped[int] = mapped_column(SmallInteger)
    # Nội dung bài, markdown
    body: Mapped[str] = mapped_column(Text)
    video_provider: Mapped[VideoProvider | None] = mapped_column(
        Enum(VideoProvider, name="video_provider", values_callable=_enum_values)
    )
    # YouTube: mã 11 ký tự trong ?v=...
    video_id: Mapped[str | None] = mapped_column(String(100))
    # Ghi nguồn: tên kênh hoặc tác giả
    video_source: Mapped[str | None] = mapped_column(String(300))
    duration_sec: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    skill: Mapped[Skill] = relationship()


class LessonProgress(Base):
    """Tiến độ của một người học trên một bài. Một dòng cho mỗi (người học, bài)."""

    __tablename__ = "lesson_progress"
    __table_args__ = (
        UniqueConstraint("user_id", "lesson_id", name="uq_lesson_progress_user_id_lesson_id"),
        CheckConstraint(
            "watched_sec >= 0 AND last_position_sec >= 0", name="ck_lesson_progress_seconds"
        ),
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
    completed_via: Mapped[CompletedVia | None] = mapped_column(
        Enum(CompletedVia, name="lesson_completed_via", values_callable=_enum_values)
    )
    first_opened_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class LearningEvent(Base):
    """Nhật ký sự kiện học, chỉ thêm, không sửa hay xoá. Đầu vào cho phân tích hành vi (E)."""

    __tablename__ = "learning_events"
    __table_args__ = (
        CheckConstraint("position_sec >= 0", name="ck_learning_events_position_sec"),
        Index("ix_learning_events_user_id_created_at", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="RESTRICT"))
    type: Mapped[LearningEventType] = mapped_column(
        Enum(LearningEventType, name="learning_event_type", values_callable=_enum_values)
    )
    # Vị trí trong video lúc xảy ra sự kiện; null với open/complete hoặc bài không có video
    position_sec: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
