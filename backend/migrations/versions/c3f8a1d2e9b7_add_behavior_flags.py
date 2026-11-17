"""add behavior flags: attempts.is_rapid_guess, reasons RUSHING and REVIEW_FIRST

Revision ID: c3f8a1d2e9b7
Revises: b5e2c7a9d104
Create Date: 2026-11-18 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c3f8a1d2e9b7"
down_revision: str | Sequence[str] | None = "b5e2c7a9d104"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "attempts",
        sa.Column("is_rapid_guess", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )
    # Autogenerate không thấy giá trị enum mới, phải thêm tay.
    op.execute("ALTER TYPE recommendation_reason ADD VALUE IF NOT EXISTS 'RUSHING'")
    op.execute("ALTER TYPE recommendation_reason ADD VALUE IF NOT EXISTS 'REVIEW_FIRST'")


def downgrade() -> None:
    # Postgres không xoá được giá trị enum: đổi các dòng dùng giá trị mới về lý do gần nhất.
    op.execute("UPDATE recommendations SET reason_code = 'STUCK' WHERE reason_code = 'RUSHING'")
    op.execute(
        "UPDATE recommendations SET reason_code = 'REVIEW_DUE' WHERE reason_code = 'REVIEW_FIRST'"
    )
    op.drop_column("attempts", "is_rapid_guess")
