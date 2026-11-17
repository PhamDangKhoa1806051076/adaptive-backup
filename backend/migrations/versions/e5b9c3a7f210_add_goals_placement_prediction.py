"""add learner goals, placement mode and mock-test prediction

Revision ID: e5b9c3a7f210
Revises: d7a2e4b19c55
Create Date: 2026-11-17 15:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5b9c3a7f210"
down_revision: str | Sequence[str] | None = "d7a2e4b19c55"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "learner_goals",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("subject_id", sa.Integer(), nullable=False),
        sa.Column("target_percent", sa.Integer(), nullable=False),
        sa.Column("exam_date", sa.Date(), nullable=True),
        sa.Column("daily_minutes", sa.Integer(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("target_percent BETWEEN 1 AND 100", name="ck_learner_goals_target"),
        sa.CheckConstraint(
            "daily_minutes BETWEEN 5 AND 240", name="ck_learner_goals_daily_minutes"
        ),
        sa.ForeignKeyConstraint(["subject_id"], ["subjects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "subject_id", name="uq_learner_goals_user_id_subject_id"),
    )
    op.add_column("practice_sessions", sa.Column("predicted_correct", sa.Float(), nullable=True))
    op.add_column("practice_sessions", sa.Column("predicted_sd", sa.Float(), nullable=True))
    # Autogenerate không thấy giá trị enum mới, phải thêm tay.
    op.execute("ALTER TYPE practice_mode ADD VALUE IF NOT EXISTS 'placement'")


def downgrade() -> None:
    op.execute("UPDATE practice_sessions SET mode = 'practice' WHERE mode = 'placement'")
    op.drop_column("practice_sessions", "predicted_sd")
    op.drop_column("practice_sessions", "predicted_correct")
    op.drop_table("learner_goals")
