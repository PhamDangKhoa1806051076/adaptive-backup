"""Tư vấn học vụ: bảng điểm sinh viên, quy chế trong kho tri thức, chat tư vấn

Revision ID: 0007_academic_advising
Revises: 0006_tutor_chat
Create Date: 2026-12-08 00:30:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_academic_advising"
down_revision: str | Sequence[str] | None = "0006_tutor_chat"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "student_grades",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("subject_code", sa.String(length=30), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("credits", sa.SmallInteger(), nullable=False),
        sa.Column("term", sa.SmallInteger(), nullable=False),
        sa.Column("score10", sa.Float(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("score10 >= 0 AND score10 <= 10", name="ck_student_grades_score10"),
        sa.CheckConstraint("credits BETWEEN 1 AND 15", name="ck_student_grades_credits"),
        sa.CheckConstraint("term BETWEEN 1 AND 20", name="ck_student_grades_term"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "subject_code", "term", name="uq_student_grades_user_subject_term"
        ),
    )
    op.create_index("ix_student_grades_user_id", "student_grades", ["user_id"])

    op.alter_column("knowledge_chunks", "course_id", existing_type=sa.Integer(), nullable=True)
    op.drop_constraint("ck_knowledge_chunks_source_type", "knowledge_chunks", type_="check")
    op.create_check_constraint(
        "ck_knowledge_chunks_source_type",
        "knowledge_chunks",
        "source_type IN ('lesson', 'explanation', 'note', 'regulation')",
    )
    op.create_check_constraint(
        "ck_knowledge_chunks_course",
        "knowledge_chunks",
        "(source_type = 'regulation') = (course_id IS NULL)",
    )

    op.drop_constraint("ck_tutor_messages_scope", "tutor_messages", type_="check")
    op.create_check_constraint(
        "ck_tutor_messages_scope", "tutor_messages", "num_nonnulls(lesson_id, track_id) <= 1"
    )


def downgrade() -> None:
    op.execute("DELETE FROM tutor_messages WHERE lesson_id IS NULL AND track_id IS NULL")
    op.drop_constraint("ck_tutor_messages_scope", "tutor_messages", type_="check")
    op.create_check_constraint(
        "ck_tutor_messages_scope", "tutor_messages", "num_nonnulls(lesson_id, track_id) = 1"
    )

    op.execute("DELETE FROM knowledge_chunks WHERE source_type = 'regulation'")
    op.drop_constraint("ck_knowledge_chunks_course", "knowledge_chunks", type_="check")
    op.drop_constraint("ck_knowledge_chunks_source_type", "knowledge_chunks", type_="check")
    op.create_check_constraint(
        "ck_knowledge_chunks_source_type",
        "knowledge_chunks",
        "source_type IN ('lesson', 'explanation', 'note')",
    )
    op.alter_column("knowledge_chunks", "course_id", existing_type=sa.Integer(), nullable=False)

    op.drop_index("ix_student_grades_user_id", table_name="student_grades")
    op.drop_table("student_grades")
