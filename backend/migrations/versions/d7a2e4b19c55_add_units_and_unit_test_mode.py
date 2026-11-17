"""add units (chapters), skills.unit_id/position and unit_test practice mode

Revision ID: d7a2e4b19c55
Revises: c3f8a1d2e9b7
Create Date: 2026-11-17 14:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d7a2e4b19c55"
down_revision: str | Sequence[str] | None = "c3f8a1d2e9b7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "units",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("subject_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("short_title", sa.String(length=100), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("position >= 1", name=op.f("ck_units_position")),
        sa.ForeignKeyConstraint(
            ["subject_id"],
            ["subjects.id"],
            name=op.f("fk_units_subject_id_subjects"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_units")),
        sa.UniqueConstraint("subject_id", "code", name="uq_units_subject_id_code"),
    )
    op.add_column("skills", sa.Column("unit_id", sa.Integer(), nullable=True))
    op.add_column(
        "skills", sa.Column("position", sa.Integer(), server_default=sa.text("0"), nullable=False)
    )
    op.create_index(op.f("ix_skills_unit_id"), "skills", ["unit_id"], unique=False)
    op.create_foreign_key(
        op.f("fk_skills_unit_id_units"),
        "skills",
        "units",
        ["unit_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column("practice_sessions", sa.Column("unit_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        op.f("fk_practice_sessions_unit_id_units"),
        "practice_sessions",
        "units",
        ["unit_id"],
        ["id"],
        ondelete="SET NULL",
    )
    # Autogenerate không thấy giá trị enum mới, phải thêm tay.
    op.execute("ALTER TYPE practice_mode ADD VALUE IF NOT EXISTS 'unit_test'")


def downgrade() -> None:
    # Postgres không xoá được giá trị enum: chuyển các bài kiểm tra chương về practice.
    op.execute("UPDATE practice_sessions SET mode = 'practice' WHERE mode = 'unit_test'")
    op.drop_constraint(
        op.f("fk_practice_sessions_unit_id_units"), "practice_sessions", type_="foreignkey"
    )
    op.drop_column("practice_sessions", "unit_id")
    op.drop_constraint(op.f("fk_skills_unit_id_units"), "skills", type_="foreignkey")
    op.drop_index(op.f("ix_skills_unit_id"), table_name="skills")
    op.drop_column("skills", "position")
    op.drop_column("skills", "unit_id")
    op.drop_table("units")
