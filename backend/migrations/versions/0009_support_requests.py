"""Yêu cầu hỗ trợ chuyển cho cán bộ (phân loại chủ đề, cờ khủng hoảng)

Revision ID: 0009_support_requests
Revises: 0008_admissions
Create Date: 2026-12-08 09:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009_support_requests"
down_revision: str | Sequence[str] | None = "0008_admissions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "support_requests",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("contact_name", sa.String(length=120), nullable=True),
        sa.Column("contact", sa.String(length=200), nullable=True),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("topic", sa.Text(), nullable=False),
        sa.Column("crisis", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("transcript", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("status", sa.Text(), server_default=sa.text("'new'"), nullable=False),
        sa.Column("staff_note", sa.Text(), nullable=True),
        sa.Column("handled_by", sa.Integer(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "topic IN ('hoc_vu', 'tai_chinh', 'tuyen_sinh', 'tam_ly', 'khac')",
            name="ck_support_requests_topic",
        ),
        sa.CheckConstraint(
            "source IN ('advising', 'admission', 'lesson', 'track')",
            name="ck_support_requests_source",
        ),
        sa.CheckConstraint(
            "status IN ('new', 'in_progress', 'done')", name="ck_support_requests_status"
        ),
        sa.CheckConstraint(
            "user_id IS NOT NULL OR contact IS NOT NULL", name="ck_support_requests_who"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["handled_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_support_requests_status_created", "support_requests", ["status", "created_at"]
    )
    op.create_index("ix_support_requests_user_id", "support_requests", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_support_requests_user_id", table_name="support_requests")
    op.drop_index("ix_support_requests_status_created", table_name="support_requests")
    op.drop_table("support_requests")
