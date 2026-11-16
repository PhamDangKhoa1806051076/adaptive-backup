"""add lessons, skill prerequisites, lesson progress and learning events

Revision ID: 7c30f09a4ca1
Revises: 6a326aa7a949
Create Date: 2026-11-16 07:14:14.477462

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "7c30f09a4ca1"
down_revision: str | Sequence[str] | None = "6a326aa7a949"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "skill_prerequisites",
        sa.Column("skill_id", sa.Integer(), nullable=False),
        sa.Column("prerequisite_id", sa.Integer(), nullable=False),
        sa.CheckConstraint("skill_id <> prerequisite_id", name="ck_skill_prerequisites_not_self"),
        sa.ForeignKeyConstraint(["skill_id"], ["skills.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["prerequisite_id"], ["skills.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("skill_id", "prerequisite_id"),
    )
    op.create_index(
        "ix_skill_prerequisites_prerequisite_id", "skill_prerequisites", ["prerequisite_id"]
    )

    op.create_table(
        "lessons",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("skill_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("video_provider", sa.Enum("youtube", name="video_provider"), nullable=True),
        sa.Column("video_id", sa.String(length=100), nullable=True),
        sa.Column("video_source", sa.String(length=300), nullable=True),
        sa.Column("duration_sec", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("position >= 1", name="ck_lessons_position"),
        sa.CheckConstraint(
            "(video_provider IS NULL AND video_id IS NULL AND video_source IS NULL "
            "AND duration_sec IS NULL) OR (video_provider IS NOT NULL AND video_id IS NOT NULL "
            "AND video_source IS NOT NULL AND duration_sec > 0)",
            name="ck_lessons_video",
        ),
        sa.ForeignKeyConstraint(["skill_id"], ["skills.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code"),
    )
    op.create_index(
        "uq_lessons_skill_id_position_active",
        "lessons",
        ["skill_id", "position"],
        unique=True,
        postgresql_where=sa.text("is_active"),
    )

    op.create_table(
        "lesson_progress",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("lesson_id", sa.Integer(), nullable=False),
        sa.Column("watched_sec", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("last_position_sec", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "completed_via", sa.Enum("video", "manual", name="lesson_completed_via"), nullable=True
        ),
        sa.Column(
            "first_opened_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "watched_sec >= 0 AND last_position_sec >= 0", name="ck_lesson_progress_seconds"
        ),
        sa.CheckConstraint(
            "(completed_at IS NULL) = (completed_via IS NULL)", name="ck_lesson_progress_completed"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["lesson_id"], ["lessons.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "lesson_id", name="uq_lesson_progress_user_id_lesson_id"),
    )

    op.create_table(
        "learning_events",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("lesson_id", sa.Integer(), nullable=False),
        sa.Column(
            "type",
            sa.Enum(
                "open", "play", "pause", "seek", "ended", "complete", name="learning_event_type"
            ),
            nullable=False,
        ),
        sa.Column("position_sec", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("position_sec >= 0", name="ck_learning_events_position_sec"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["lesson_id"], ["lessons.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_learning_events_user_id_created_at", "learning_events", ["user_id", "created_at"]
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_learning_events_user_id_created_at", table_name="learning_events")
    op.drop_table("learning_events")
    op.drop_table("lesson_progress")
    op.drop_index(
        "uq_lessons_skill_id_position_active",
        table_name="lessons",
        postgresql_where=sa.text("is_active"),
    )
    op.drop_table("lessons")
    op.drop_index("ix_skill_prerequisites_prerequisite_id", table_name="skill_prerequisites")
    op.drop_table("skill_prerequisites")

    # drop_table không tự xoá kiểu ENUM của Postgres
    bind = op.get_bind()
    sa.Enum(name="learning_event_type").drop(bind, checkfirst=True)
    sa.Enum(name="lesson_completed_via").drop(bind, checkfirst=True)
    sa.Enum(name="video_provider").drop(bind, checkfirst=True)
