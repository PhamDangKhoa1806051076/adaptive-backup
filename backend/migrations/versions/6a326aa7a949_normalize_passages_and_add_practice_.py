"""normalize passages and add practice constraints

Revision ID: 6a326aa7a949
Revises: ace28db33215
Create Date: 2026-11-16 12:11:21.071270

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "6a326aa7a949"
down_revision: str | Sequence[str] | None = "ace28db33215"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "passages",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code"),
    )
    op.add_column("questions", sa.Column("passage_id", sa.Integer(), nullable=True))
    op.create_index("ix_questions_passage_id", "questions", ["passage_id"], unique=False)
    op.create_foreign_key(
        "questions_passage_id_fkey",
        "questions",
        "passages",
        ["passage_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    op.execute(
        """
        INSERT INTO passages (code, content)
        SELECT regexp_replace(MIN(code), '_[0-9]+$', ''), passage
        FROM questions
        WHERE passage IS NOT NULL
        GROUP BY passage
        ORDER BY MIN(id)
        """
    )
    op.execute(
        """
        UPDATE questions
        SET passage_id = p.id
        FROM passages p
        WHERE questions.passage = p.content
        """
    )

    op.drop_column("questions", "passage")

    op.add_column("attempts", sa.Column("p_mastery_before", sa.Float(), nullable=True))
    op.add_column("attempts", sa.Column("p_mastery_after", sa.Float(), nullable=True))
    op.add_column("attempts", sa.Column("predicted_correct", sa.Float(), nullable=True))
    op.create_check_constraint(
        "ck_attempts_p_mastery_before",
        "attempts",
        "p_mastery_before BETWEEN 0 AND 1",
    )
    op.create_check_constraint(
        "ck_attempts_p_mastery_after",
        "attempts",
        "p_mastery_after BETWEEN 0 AND 1",
    )
    op.create_check_constraint(
        "ck_attempts_predicted_correct",
        "attempts",
        "predicted_correct BETWEEN 0 AND 1",
    )

    op.execute(
        """
        UPDATE practice_sessions
        SET finished_at = now()
        WHERE id IN (
            SELECT id
            FROM (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        PARTITION BY user_id, subject_id
                        ORDER BY started_at DESC, id DESC
                    ) AS rn
                FROM practice_sessions
                WHERE finished_at IS NULL
            ) ranked
            WHERE rn > 1
        )
        """
    )
    op.create_index(
        "uq_practice_sessions_open",
        "practice_sessions",
        ["user_id", "subject_id"],
        unique=True,
        postgresql_where=sa.text("finished_at IS NULL"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        "uq_practice_sessions_open",
        table_name="practice_sessions",
        postgresql_where=sa.text("finished_at IS NULL"),
    )

    op.drop_constraint("ck_attempts_predicted_correct", "attempts", type_="check")
    op.drop_constraint("ck_attempts_p_mastery_after", "attempts", type_="check")
    op.drop_constraint("ck_attempts_p_mastery_before", "attempts", type_="check")
    op.drop_column("attempts", "predicted_correct")
    op.drop_column("attempts", "p_mastery_after")
    op.drop_column("attempts", "p_mastery_before")

    op.add_column("questions", sa.Column("passage", sa.Text(), nullable=True))
    op.execute(
        """
        UPDATE questions
        SET passage = p.content
        FROM passages p
        WHERE questions.passage_id = p.id
        """
    )
    op.drop_constraint("questions_passage_id_fkey", "questions", type_="foreignkey")
    op.drop_index("ix_questions_passage_id", table_name="questions")
    op.drop_column("questions", "passage_id")
    op.drop_table("passages")
