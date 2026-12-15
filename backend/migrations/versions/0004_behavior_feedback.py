"""Nhận định hành vi: nguyên nhân, ảnh hưởng, phản hồi của người học

Revision ID: 0004_behavior_feedback
Revises: 0003_course_config_ai_queue
Create Date: 2026-11-24 22:30:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_behavior_feedback"
down_revision: str | Sequence[str] | None = "0003_course_config_ai_queue"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "behavior_insights"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("cause", sa.Text(), nullable=True))
    op.add_column(TABLE, sa.Column("impact", sa.Text(), nullable=True))
    op.add_column(TABLE, sa.Column("user_feedback", sa.Text(), nullable=True))
    op.add_column(TABLE, sa.Column("feedback_reason_code", sa.Text(), nullable=True))
    op.add_column(TABLE, sa.Column("feedback_note", sa.String(200), nullable=True))
    op.add_column(TABLE, sa.Column("feedback_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "ck_behavior_insights_user_feedback",
        TABLE,
        "user_feedback IS NULL OR user_feedback IN ('agree', 'disagree')",
    )
    op.create_check_constraint(
        "ck_behavior_insights_feedback_reason",
        TABLE,
        "feedback_reason_code IS NULL OR feedback_reason_code IN "
        "('not_true', 'already_fixed', 'special_reason', 'unclear')",
    )
    op.create_index("ix_behavior_insights_run_id", TABLE, ["run_id"])


def downgrade() -> None:
    op.drop_index("ix_behavior_insights_run_id", table_name=TABLE)
    op.drop_constraint("ck_behavior_insights_feedback_reason", TABLE, type_="check")
    op.drop_constraint("ck_behavior_insights_user_feedback", TABLE, type_="check")
    for column in (
        "feedback_at",
        "feedback_note",
        "feedback_reason_code",
        "user_feedback",
        "impact",
        "cause",
    ):
        op.drop_column(TABLE, column)
