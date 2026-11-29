"""Định hướng đa môn (Tầng 1): mục tiêu, môn theo mục tiêu, tiên quyết liên môn, lời khuyên

Revision ID: 0005_tracks
Revises: 0004_behavior_feedback
Create Date: 2026-11-29 20:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_tracks"
down_revision: str | Sequence[str] | None = "0004_behavior_feedback"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _now(name: str) -> sa.Column:
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _vector(name: str) -> sa.Column:
    return sa.Column(
        name, postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False
    )


def upgrade() -> None:
    op.create_table(
        "tracks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        _vector("skill_vector"),
        sa.Column("position", sa.SmallInteger(), server_default=sa.text("1"), nullable=False),
        sa.Column("status", sa.Text(), server_default=sa.text("'published'"), nullable=False),
        _now("created_at"),
        sa.CheckConstraint("kind IN ('major', 'career')", name="ck_tracks_kind"),
        sa.CheckConstraint("status IN ('draft', 'published', 'hidden')", name="ck_tracks_status"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code"),
    )
    op.create_table(
        "track_courses",
        sa.Column("track_id", sa.Integer(), nullable=False),
        sa.Column("course_id", sa.Integer(), nullable=False),
        sa.Column("subject_code", sa.String(length=30), nullable=False),
        sa.Column("importance", sa.Text(), nullable=False),
        sa.Column("weight", sa.Float(), nullable=False),
        _vector("course_vector"),
        sa.Column("position", sa.SmallInteger(), server_default=sa.text("1"), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.CheckConstraint(
            "importance IN ('core', 'important', 'elective', 'optional')",
            name="ck_track_courses_importance",
        ),
        sa.CheckConstraint("weight >= 0 AND weight <= 1", name="ck_track_courses_weight"),
        sa.ForeignKeyConstraint(["track_id"], ["tracks.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("track_id", "course_id"),
    )
    op.create_table(
        "course_prerequisites",
        sa.Column("course_id", sa.Integer(), nullable=False),
        sa.Column("prerequisite_course_id", sa.Integer(), nullable=False),
        sa.Column("min_mastery_ratio", sa.Float(), server_default=sa.text("0.7"), nullable=False),
        sa.CheckConstraint(
            "min_mastery_ratio > 0 AND min_mastery_ratio <= 1",
            name="ck_course_prerequisites_min_mastery_ratio",
        ),
        sa.CheckConstraint(
            "course_id <> prerequisite_course_id", name="ck_course_prerequisites_not_self"
        ),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["prerequisite_course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("course_id", "prerequisite_course_id"),
    )
    op.create_table(
        "user_tracks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("track_id", sa.Integer(), nullable=False),
        _now("updated_at"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["track_id"], ["tracks.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id"),
    )
    op.create_table(
        "user_course_background",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("course_id", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), server_default=sa.text("'self_known'"), nullable=False),
        _now("updated_at"),
        sa.CheckConstraint(
            "status IN ('self_known', 'placement_passed')",
            name="ck_user_course_background_status",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "course_id"),
    )
    op.create_table(
        "track_advices",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("track_id", sa.Integer(), nullable=False),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("model", sa.String(length=100), nullable=True),
        sa.Column("content", postgresql.JSONB(), nullable=False),
        _now("created_at"),
        sa.CheckConstraint("source IN ('ai', 'fallback')", name="ck_track_advices_source"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["track_id"], ["tracks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_track_advices_user_track_created",
        "track_advices",
        ["user_id", "track_id", sa.text("created_at DESC")],
    )


def downgrade() -> None:
    op.drop_index("ix_track_advices_user_track_created", table_name="track_advices")
    for table in (
        "track_advices",
        "user_course_background",
        "user_tracks",
        "course_prerequisites",
        "track_courses",
        "tracks",
    ):
        op.drop_table(table)
