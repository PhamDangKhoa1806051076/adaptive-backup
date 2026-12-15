"""Cấu hình theo khóa, mã lỗi phương án sai, hàng đợi AI cho phép một việc chờ sau việc đang chạy

Revision ID: 0003_course_config_ai_queue
Revises: 0002_more_insight_kinds
Create Date: 2026-11-24 21:30:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_course_config_ai_queue"
down_revision: str | Sequence[str] | None = "0002_more_insight_kinds"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

KEY = ["user_id", "course_id", "task"]


def upgrade() -> None:
    op.add_column(
        "courses",
        sa.Column(
            "config",
            postgresql.JSONB(),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
    )
    op.add_column("question_options", sa.Column("error_code", sa.String(50), nullable=True))
    op.drop_index("uq_ai_runs_pending", table_name="ai_runs")
    for status in ("queued", "running"):
        op.create_index(
            f"uq_ai_runs_{status}",
            "ai_runs",
            KEY,
            unique=True,
            postgresql_where=sa.text(f"status = '{status}'"),
        )


def downgrade() -> None:
    # Bản cũ chỉ cho một việc chờ hoặc đang chạy: có cả hai thì bỏ việc chờ
    op.execute(
        "DELETE FROM ai_runs q USING ai_runs r "
        "WHERE q.status = 'queued' AND r.status = 'running' AND q.user_id = r.user_id "
        "AND q.course_id = r.course_id AND q.task = r.task"
    )
    op.drop_index("uq_ai_runs_queued", table_name="ai_runs")
    op.drop_index("uq_ai_runs_running", table_name="ai_runs")
    op.create_index(
        "uq_ai_runs_pending",
        "ai_runs",
        KEY,
        unique=True,
        postgresql_where=sa.text("status IN ('queued', 'running')"),
    )
    op.drop_column("question_options", "error_code")
    op.drop_column("courses", "config")
