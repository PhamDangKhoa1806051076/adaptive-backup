"""add mock (timed test) practice mode

Revision ID: b5e2c7a9d104
Revises: 388d3e03f77c
Create Date: 2026-11-17 10:30:00.000000

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b5e2c7a9d104"
down_revision: str | Sequence[str] | None = "388d3e03f77c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Autogenerate không thấy giá trị enum mới, phải thêm tay.
    op.execute("ALTER TYPE practice_mode ADD VALUE IF NOT EXISTS 'mock'")


def downgrade() -> None:
    # Postgres không xoá được một giá trị enum nên 'mock' vẫn còn trong practice_mode.
    # Chuyển các bài thi thử về practice để code của bản trước đọc được.
    op.execute("UPDATE practice_sessions SET mode = 'practice' WHERE mode = 'mock'")
