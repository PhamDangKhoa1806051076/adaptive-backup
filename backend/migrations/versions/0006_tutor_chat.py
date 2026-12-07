"""Gia sư trò chuyện: vector cho kho tri thức, chat theo mục tiêu

Revision ID: 0006_tutor_chat
Revises: 0005_tracks
Create Date: 2026-12-01 14:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006_tutor_chat"
down_revision: str | Sequence[str] | None = "0005_tracks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "knowledge_chunks", sa.Column("embedding", postgresql.ARRAY(sa.REAL()), nullable=True)
    )
    op.add_column(
        "knowledge_chunks", sa.Column("embed_model", sa.String(length=100), nullable=True)
    )

    op.alter_column("ai_runs", "course_id", existing_type=sa.Integer(), nullable=True)

    op.alter_column("tutor_messages", "lesson_id", existing_type=sa.Integer(), nullable=True)
    op.add_column("tutor_messages", sa.Column("track_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_tutor_messages_track_id_tracks",
        "tutor_messages",
        "tracks",
        ["track_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_check_constraint(
        "ck_tutor_messages_scope", "tutor_messages", "num_nonnulls(lesson_id, track_id) = 1"
    )
    op.create_index("ix_tutor_messages_user_id_track_id", "tutor_messages", ["user_id", "track_id"])


def downgrade() -> None:
    op.execute("DELETE FROM tutor_messages WHERE lesson_id IS NULL")
    op.drop_index("ix_tutor_messages_user_id_track_id", table_name="tutor_messages")
    op.drop_constraint("ck_tutor_messages_scope", "tutor_messages", type_="check")
    op.drop_constraint("fk_tutor_messages_track_id_tracks", "tutor_messages", type_="foreignkey")
    op.drop_column("tutor_messages", "track_id")
    op.alter_column("tutor_messages", "lesson_id", existing_type=sa.Integer(), nullable=False)

    op.execute("DELETE FROM ai_runs WHERE course_id IS NULL")
    op.alter_column("ai_runs", "course_id", existing_type=sa.Integer(), nullable=False)

    op.drop_column("knowledge_chunks", "embed_model")
    op.drop_column("knowledge_chunks", "embedding")
