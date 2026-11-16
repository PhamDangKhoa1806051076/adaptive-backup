"""add skill review, recommendations and adaptive practice mode

Revision ID: 388d3e03f77c
Revises: 7c30f09a4ca1
Create Date: 2026-11-16 14:06:23.097300

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "388d3e03f77c"
down_revision: str | Sequence[str] | None = "7c30f09a4ca1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

RECOMMENDATION_REASONS = (
    "RESUME",
    "STUCK",
    "REVIEW_DUE",
    "CONTINUE",
    "NEW_LESSON",
    "WEAKEST",
    "EARLY_REVIEW",
)


def upgrade() -> None:
    """Upgrade schema."""
    # Autogenerate không thấy giá trị enum mới, phải thêm tay.
    # Không dùng giá trị 'adaptive' trong migration này: Postgres không cho dùng
    # giá trị enum vừa thêm trong cùng transaction.
    op.execute("ALTER TYPE practice_mode ADD VALUE IF NOT EXISTS 'adaptive'")

    op.create_table(
        "skill_review",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("skill_id", sa.Integer(), nullable=False),
        sa.Column("interval_days", sa.Float(), nullable=False),
        sa.Column("reps", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("interval_days > 0", name="ck_skill_review_interval_days"),
        sa.CheckConstraint("reps >= 0", name="ck_skill_review_reps"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["skill_id"], ["skills.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "skill_id", name="uq_skill_review_user_id_skill_id"),
    )
    op.create_index("ix_skill_review_user_id_due_at", "skill_review", ["user_id", "due_at"])

    op.create_table(
        "recommendations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("subject_id", sa.Integer(), nullable=False),
        sa.Column("skill_id", sa.Integer(), nullable=True),
        sa.Column("lesson_id", sa.Integer(), nullable=True),
        sa.Column(
            "reason_code",
            sa.Enum(*RECOMMENDATION_REASONS, name="recommendation_reason"),
            nullable=False,
        ),
        sa.Column("rank", sa.SmallInteger(), nullable=False),
        sa.Column("p_mastery", sa.Float(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("rank BETWEEN 0 AND 2", name="ck_recommendations_rank"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["subject_id"], ["subjects.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["skill_id"], ["skills.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["lesson_id"], ["lessons.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_recommendations_user_id_subject_id_created_at",
        "recommendations",
        ["user_id", "subject_id", "created_at"],
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_recommendations_user_id_subject_id_created_at", table_name="recommendations")
    op.drop_table("recommendations")
    # drop_table không xoá kiểu enum; thiếu dòng này thì upgrade lại sẽ lỗi "already exists".
    sa.Enum(name="recommendation_reason").drop(op.get_bind(), checkfirst=True)

    op.drop_index("ix_skill_review_user_id_due_at", table_name="skill_review")
    op.drop_table("skill_review")

    # Postgres không xoá được một giá trị enum nên 'adaptive' vẫn còn trong practice_mode.
    # Chuyển các phiên adaptive về practice để code của bản trước đọc được.
    op.execute("UPDATE practice_sessions SET mode = 'practice' WHERE mode = 'adaptive'")
