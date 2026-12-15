"""Tự dựng kho tri thức khi backend khởi động (tắt bằng TUTOR_AUTO_INDEX=false).

Thành viên pull code mới, seed lại hoặc sửa bài giảng không cần nhớ chạy scripts.build_knowledge:
luồng nền đồng bộ đoạn cho mọi khóa (nhanh, không cần model) rồi nhúng các đoạn chưa có vector.
Thiếu model embedding hoặc Ollama tắt thì chỉ ghi cảnh báo, gia sư vẫn tìm theo từ khóa. Nhiều
tiến trình backend cùng mở thì chỉ tiến trình giữ được khóa Postgres làm việc này.
"""

import logging
import threading

from sqlalchemy import Engine, func, select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import engine
from app.models.content import Course
from app.models.knowledge import KnowledgeChunk
from app.modules.ai.client import AiError, get_embedder
from app.modules.tutor import knowledge

# Ghi vào log của uvicorn để hiện ngay trên màn hình chạy backend (logger của app mặc định ẩn INFO)
log = logging.getLogger("uvicorn.error")
LOCK_KEY = 7_240_001  # khác khóa của luồng AI (ai/queue.py)


def index_all(bind: Engine = engine) -> dict[str, int]:
    """Đồng bộ và nhúng cho mọi khóa đã xuất bản; trả tổng số đoạn thêm / xóa / nhúng."""
    total = {"added": 0, "removed": 0, "embedded": 0}
    conn = bind.connect().execution_options(isolation_level="AUTOCOMMIT")
    conn.detach()
    try:
        if not conn.scalar(text("SELECT pg_try_advisory_lock(:k)"), {"k": LOCK_KEY}):
            return total
        with Session(bind=bind) as db:
            published = select(Course.id).where(Course.status == "published").order_by(Course.id)
            ids = list(db.scalars(published))
            for cid in ids:
                stats = knowledge.sync_course(db, cid, None)
                db.commit()
                total["added"] += stats["added"]
                total["removed"] += stats["removed"]
            # Kho quy chế học vụ cho cố vấn ở trang Tư vấn (không thuộc khóa nào)
            stats = knowledge.sync_regulations(db, None)
            db.commit()
            total["added"] += stats["added"]
            total["removed"] += stats["removed"]
            # Kho tư vấn tuyển sinh cho trang công khai /tuyen-sinh
            stats = knowledge.sync_admissions(db, None)
            db.commit()
            total["added"] += stats["added"]
            total["removed"] += stats["removed"]
            embedder = get_embedder()
            if embedder is None:
                return total
            missing = db.scalar(
                select(func.count(KnowledgeChunk.id)).where(
                    KnowledgeChunk.course_id.in_(ids) | (KnowledgeChunk.course_id.is_(None)),
                    KnowledgeChunk.embed_model.is_distinct_from(embedder.model),
                )
            )
            if not missing:
                return total
            log.info(
                "Gia sư AI: đang nhúng %s đoạn bằng %s (chạy nền, lần đầu có thể mất vài phút; "
                "trong lúc chờ gia sư vẫn trả lời được)",
                missing,
                embedder.model,
            )
            try:
                for cid in ids:
                    total["embedded"] += knowledge.embed_missing(db, cid, embedder)
                for source in (knowledge.REGULATION, knowledge.ADMISSION):
                    total["embedded"] += knowledge.embed_missing(db, None, embedder, source=source)
            except AiError as e:
                db.rollback()
                log.warning(
                    "Gia sư AI: chưa nhúng được vector (%s). Tải model: ollama pull %s. "
                    "Trong lúc đó gia sư tìm theo từ khóa.",
                    e,
                    settings.AI_EMBED_MODEL,
                )
        return total
    finally:
        conn.close()


def _run() -> None:
    try:
        stats = index_all()
        if any(stats.values()):
            log.info(
                "Gia sư AI: kho tri thức xong (thêm %s, xóa %s, nhúng %s đoạn)",
                stats["added"],
                stats["removed"],
                stats["embedded"],
            )
    except Exception:  # noqa: BLE001 - lỗi gì cũng không được làm sập backend
        log.exception("Gia sư AI: dựng kho tri thức lỗi")


def start() -> threading.Thread:
    t = threading.Thread(target=_run, name="tutor-index", daemon=True)
    t.start()
    return t
