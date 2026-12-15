"""Tư vấn tuyển sinh: kho tri thức thêm nguồn 'admission' (không thuộc khóa nào)

Revision ID: 0008_admissions
Revises: 0007_academic_advising
Create Date: 2026-12-08 01:30:00

"""

from collections.abc import Sequence

from alembic import op

revision: str = "0008_admissions"
down_revision: str | Sequence[str] | None = "0007_academic_advising"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("ck_knowledge_chunks_course", "knowledge_chunks", type_="check")
    op.drop_constraint("ck_knowledge_chunks_source_type", "knowledge_chunks", type_="check")
    op.create_check_constraint(
        "ck_knowledge_chunks_source_type",
        "knowledge_chunks",
        "source_type IN ('lesson', 'explanation', 'note', 'regulation', 'admission')",
    )
    op.create_check_constraint(
        "ck_knowledge_chunks_course",
        "knowledge_chunks",
        "(source_type IN ('regulation', 'admission')) = (course_id IS NULL)",
    )


def downgrade() -> None:
    op.execute("DELETE FROM knowledge_chunks WHERE source_type = 'admission'")
    op.drop_constraint("ck_knowledge_chunks_course", "knowledge_chunks", type_="check")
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
