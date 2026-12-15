"""Dựng kho tri thức cho gia sư AI: bài giảng, lời giải, quy chế, tuyển sinh; nhúng vector.

Chạy từ thư mục backend/ sau khi đã seed khóa học:

    python -m scripts.build_knowledge              # mọi khóa đã xuất bản
    python -m scripts.build_knowledge --course sql # một khóa
    python -m scripts.build_knowledge --no-embed   # chỉ cắt đoạn (tìm theo từ khóa)

Chạy lại bao nhiêu lần cũng được: đoạn không đổi giữ nguyên vector, chỉ nhúng đoạn mới hoặc đoạn
nhúng bằng model khác. Vector dùng AI_EMBED_PROVIDER / AI_EMBED_MODEL trong backend/.env
(mặc định bge-m3 qua Ollama; tải bằng `ollama pull bge-m3`).
"""

import argparse
import time

from sqlalchemy import select

from app.core.config import settings
from app.core.db import SessionLocal
from app.models.content import Course
from app.modules.ai.client import AiError, get_embedder
from app.modules.tutor import knowledge


def build(course_code: str | None = None, embed: bool = True, strict: bool = True) -> None:
    """Đồng bộ đoạn và nhúng vector. strict=False: nhúng lỗi thì chỉ cảnh báo (vẫn tìm theo từ
    khóa), dùng khi chuẩn bị máy demo."""
    embedder = get_embedder() if embed else None
    print(
        "  vector: "
        + (f"{embedder.model} ({settings.AI_EMBED_PROVIDER})" if embedder else "không dùng"),
        flush=True,
    )
    with SessionLocal() as db:
        q = select(Course).where(Course.status == "published").order_by(Course.id)
        if course_code:
            q = q.where(Course.code == course_code)
        courses = db.scalars(q).all()
        if not courses:
            raise SystemExit("Không có khóa nào (đã chạy python -m scripts.seed chưa?)")
        # Kho quy chế học vụ (trang Tư vấn) và kho tuyển sinh (trang /tuyen-sinh) đi kèm khi
        # dựng mọi khóa
        targets = [(c.code, c.id, None) for c in courses]
        if not course_code:
            targets += [
                ("quy-che", None, knowledge.REGULATION),
                ("tuyen-sinh", None, knowledge.ADMISSION),
            ]
        for label, course_id, source in targets:
            t0 = time.monotonic()
            if source == knowledge.REGULATION:
                stats = knowledge.sync_regulations(db, None)
            elif source == knowledge.ADMISSION:
                stats = knowledge.sync_admissions(db, None)
            else:
                stats = knowledge.sync_course(db, course_id, None)
            db.commit()
            line = f"  {label:10} {stats['total']:4} đoạn (+{stats['added']} / -{stats['removed']})"
            if embedder is not None:
                try:
                    n = knowledge.embed_missing(
                        db,
                        course_id,
                        embedder,
                        source=source or knowledge.REGULATION,
                        progress=lambda d, t: print(f"\r  nhúng {d}/{t}", end="", flush=True),
                    )
                    print("\r", end="")
                    line += f", nhúng {n}"
                except AiError as e:
                    db.rollback()
                    hint = (
                        f"Tải model: ollama pull {settings.AI_EMBED_MODEL}, "
                        "hoặc chạy với --no-embed để chỉ tìm theo từ khóa."
                    )
                    if strict:
                        raise SystemExit(f"\nKhông nhúng được vector: {e}\n{hint}") from e
                    print(f"\n  Bỏ qua vector (gia sư chỉ tìm theo từ khóa): {e}\n  {hint}")
                    embedder = None
            print(f"{line} ({time.monotonic() - t0:.1f}s)", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--course", help="mã khóa (vd sql); bỏ trống là mọi khóa đã xuất bản")
    parser.add_argument("--no-embed", action="store_true", help="không nhúng vector")
    args = parser.parse_args()
    build(args.course, embed=not args.no_embed)


if __name__ == "__main__":
    main()
