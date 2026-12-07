"""Đo chất lượng tìm đoạn trích của gia sư AI: từ khóa, vector, lai (RRF).

Bộ câu hỏi viết theo lời người học (cố tình ít trùng từ khóa với bài giảng), mỗi câu gắn bài đúng.
Một câu tính là trúng khi trong top-k có đoạn thuộc bài đúng; MRR lấy hạng của đoạn trúng đầu tiên.

    python -m scripts.eval_retrieval            # khóa sql, k = TUTOR_TOP_K
    python -m scripts.eval_retrieval --k 3

Cần kho tri thức đã nhúng vector (python -m scripts.build_knowledge).
"""

import argparse
import time

from sqlalchemy import select

from app.core.config import settings
from app.core.db import SessionLocal
from app.models.content import Course, Lesson
from app.modules.ai.client import get_embedder
from app.modules.tutor import knowledge

# (câu hỏi, mã bài đúng; nhiều bài cách nhau "|" khi bài nào cũng trả lời được)
SQL_QUESTIONS = [
    ("Muốn lọc các nhóm có số lượng nhân viên lớn hơn 5 thì làm sao?", "sql_aggregate_01"),
    ("Tại sao không đặt COUNT(*) trong WHERE được?", "sql_aggregate_01"),
    ("Lấy 3 người có lương cao nhất công ty", "sql_select_01"),
    ("Bỏ qua 10 dòng đầu rồi lấy 10 dòng tiếp theo để phân trang", "sql_select_01"),
    ("So sánh một cột với NULL bằng dấu bằng có được không?", "sql_where_01"),
    ("Tìm tên bắt đầu bằng chữ N", "sql_where_01"),
    ("Thay giá trị trống bằng 0 khi hiển thị", "sql_expressions_01"),
    ("Phân loại lương thành cao, trung bình, thấp ngay trong câu truy vấn", "sql_expressions_01"),
    ("Ghép bảng nhân viên với bảng phòng ban qua mã phòng", "sql_inner_join_01"),
    ("Liệt kê cả khách hàng chưa từng đặt đơn nào", "sql_outer_join_01"),
    ("Tìm nhân viên cùng với tên người quản lý của họ trong cùng một bảng", "sql_outer_join_01"),
    ("Gộp kết quả hai truy vấn và loại bỏ dòng trùng", "sql_set_ops_01"),
    ("Lấy những sản phẩm chưa từng được bán", "sql_subquery_01|sql_outer_join_01"),
    ("Đặt tên tạm cho một truy vấn trung gian để dùng lại ở bước sau", "sql_cte_01"),
    ("Xếp hạng nhân viên theo lương trong từng phòng ban", "sql_window_01"),
    ("Tính doanh thu cộng dồn theo từng ngày", "sql_window_01"),
    ("Xóa nhầm dữ liệu thì có quay lại được không?", "sql_dml_01"),
    ("Không cho phép hai người dùng trùng email", "sql_ddl_constraints_01"),
]


def evaluate(db, course_id: int, k: int, embedder) -> dict:
    code_of = dict(db.execute(select(Lesson.id, Lesson.code)).all())
    modes = {"tu_khoa": None, "lai_rrf": embedder}
    out = {}
    for mode, emb in modes.items():
        hits, rr, ms = 0, 0.0, 0.0
        misses = []
        for question, want in SQL_QUESTIONS:
            t0 = time.monotonic()
            found = knowledge.search(db, [course_id], question, k, emb)
            ms += (time.monotonic() - t0) * 1000
            ranks = [
                i for i, h in enumerate(found, 1) if code_of.get(h.lesson_id) in want.split("|")
            ]
            if ranks:
                hits += 1
                rr += 1 / ranks[0]
            else:
                misses.append(question)
        n = len(SQL_QUESTIONS)
        out[mode] = {"hit": hits / n, "mrr": rr / n, "ms": ms / n, "misses": misses}
    if embedder is not None:  # chỉ vector, để thấy phần đóng góp của từng phía
        qvecs = embedder.embed([q for q, _ in SQL_QUESTIONS])
        hits, rr = 0, 0.0
        for (_question, want), qv in zip(SQL_QUESTIONS, qvecs, strict=True):
            ranked = knowledge.vector_ranking(db, [course_id], qv, embedder.model, k)
            lessons = dict(
                db.execute(
                    select(knowledge.KnowledgeChunk.id, knowledge.KnowledgeChunk.lesson_id).where(
                        knowledge.KnowledgeChunk.id.in_([cid for cid, _ in ranked])
                    )
                ).all()
            )
            ranks = [
                i
                for i, (cid, _) in enumerate(ranked, 1)
                if code_of.get(lessons[cid]) in want.split("|")
            ]
            if ranks:
                hits += 1
                rr += 1 / ranks[0]
        n = len(SQL_QUESTIONS)
        out["vector"] = {"hit": hits / n, "mrr": rr / n, "ms": None, "misses": []}
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--k", type=int, default=settings.TUTOR_TOP_K)
    args = parser.parse_args()
    embedder = get_embedder()
    with SessionLocal() as db:
        course = db.scalar(select(Course).where(Course.code == "sql"))
        if course is None:
            raise SystemExit("Chưa có khóa sql (chạy python -m scripts.seed)")
        res = evaluate(db, course.id, args.k, embedder)
    model = embedder.model if embedder else "không"
    print(f"{len(SQL_QUESTIONS)} câu hỏi, khóa sql, top-{args.k}, vector: {model}")
    for mode, r in res.items():
        ms = f"{r['ms']:.0f} ms/câu" if r["ms"] is not None else ""
        print(f"  {mode:8} trúng {r['hit']:.0%}  MRR {r['mrr']:.2f}  {ms}")
        for q in r["misses"]:
            print(f"           trượt: {q}")


if __name__ == "__main__":
    main()
