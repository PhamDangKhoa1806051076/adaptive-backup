"""Nhóm 3: kho tri thức.

Nội dung bài giảng, lời giải và ghi chú cắt thành đoạn ngắn, mỗi đoạn một dòng; dựng lại khi
bài hoặc câu hỏi thay đổi. Luôn lọc theo khóa (và kỹ năng) trước khi tìm.

Vector lưu dạng mảng REAL[] kèm tên model đã nhúng (đổi model thì nhúng lại). Mỗi khóa chỉ vài
trăm đoạn nên tính cosine trong Python sau khi lọc theo khóa, không cần cài pgvector.
"""

from datetime import datetime

from sqlalchemy import REAL, CheckConstraint, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import ARRAY, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import check_in, created_at_column

# regulation: quy chế học vụ (data/advising/docs); admission: tư vấn tuyển sinh
# (data/admissions/docs). Hai nguồn này không thuộc khóa nào (course_id NULL)
CHUNK_SOURCE_TYPES = ("lesson", "explanation", "note", "regulation", "admission")
CHUNK_STATUSES = ("active", "hidden")


class KnowledgeChunk(Base):
    __tablename__ = "knowledge_chunks"
    __table_args__ = (
        check_in("source_type", CHUNK_SOURCE_TYPES, "ck_knowledge_chunks_source_type"),
        check_in("status", CHUNK_STATUSES, "ck_knowledge_chunks_status"),
        CheckConstraint(
            "(source_type IN ('regulation', 'admission')) = (course_id IS NULL)",
            name="ck_knowledge_chunks_course",
        ),
        Index("ix_knowledge_chunks_course_id_skill_id", "course_id", "skill_id"),
        Index("ix_knowledge_chunks_search_text", "search_text", postgresql_using="gin"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    course_id: Mapped[int | None] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    lesson_id: Mapped[int | None] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"))
    question_id: Mapped[int | None] = mapped_column(ForeignKey("questions.id", ondelete="CASCADE"))
    skill_id: Mapped[int | None] = mapped_column(ForeignKey("skills.id", ondelete="CASCADE"))
    source_type: Mapped[str] = mapped_column(Text)
    # Vị trí để trích dẫn, vd "Bài 3 › Mục 2"
    locator: Mapped[str] = mapped_column(String(200))
    content: Mapped[str] = mapped_column(Text)
    # Tìm theo từ khóa, giữ đúng thuật ngữ
    search_text: Mapped[str | None] = mapped_column(TSVECTOR)
    # Biết đoạn nào đổi để nhúng lại
    content_hash: Mapped[str] = mapped_column(String(64))
    embedding: Mapped[list[float] | None] = mapped_column(ARRAY(REAL))
    embed_model: Mapped[str | None] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(Text, default="active", server_default=text("'active'"))
    created_at: Mapped[datetime] = created_at_column()
