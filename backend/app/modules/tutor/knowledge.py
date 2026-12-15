"""Kho tri thức: dựng đoạn từ bài giảng và lời giải, tìm đoạn liên quan cho câu hỏi.

Tìm kiếm lai: từ khóa (tsvector 'simple', giữ đúng thuật ngữ như LEFT JOIN, NULL) và vector
(cosine), gộp hai bảng xếp hạng bằng Reciprocal Rank Fusion. Luôn lọc theo khóa trước khi tìm.
Quy chế học vụ (data/advising/docs) là một kho riêng không thuộc khóa nào (source_type
'regulation', course_id NULL), cố vấn học vụ chỉ tìm trong kho này. Tương tự, tài liệu tư vấn
tuyển sinh (data/admissions/docs) là kho 'admission' cho trang công khai /tuyen-sinh.
Không có embedding (tắt hoặc Ollama lỗi) thì chỉ tìm theo từ khóa.
"""

import logging
import math
import re
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import delete, func, select, text, update
from sqlalchemy.orm import Session, selectinload

from app.models.content import Lesson, Question, Unit
from app.models.knowledge import KnowledgeChunk
from app.modules.advising.rules import ADVISING_DIR
from app.modules.ai.client import AiError, Embedder
from app.modules.tutor.chunking import content_hash, question_text, split_markdown

log = logging.getLogger(__name__)

TS_CONFIG = "simple"  # tiếng Việt không có bộ tách gốc từ; 'simple' chỉ hạ chữ thường
EMBED_BATCH = 16
CANDIDATES = 20  # số ứng viên mỗi phía trước khi gộp
RRF_K = 60
LESSON_BOOST = 0.5  # đoạn thuộc đúng bài đang mở được cộng thêm nửa điểm hạng nhất
LOCATOR_MAX = 200
REGULATION = "regulation"
REGULATION_DIR = ADVISING_DIR / "docs"
ADMISSION = "admission"
ADMISSION_DIR = ADVISING_DIR.parent / "admissions" / "docs"


def owner(course_id: int | None, source: str = REGULATION):
    """Điều kiện lọc kho: một khóa, hoặc kho không thuộc khóa nào (quy chế / tuyển sinh)."""
    if course_id is None:
        return KnowledgeChunk.source_type == source
    return KnowledgeChunk.course_id == course_id


def scope_filter(course_ids: list[int], source: str | None = None):
    """source: chỉ tìm trong kho quy chế hoặc tuyển sinh; None: trong các khóa đã cho."""
    if source:
        return KnowledgeChunk.source_type == source
    return KnowledgeChunk.course_id.in_(course_ids)


@dataclass
class Hit:
    id: int
    course_id: int | None
    lesson_id: int | None
    source_type: str
    locator: str
    content: str
    score: float


def _locator(*parts: str) -> str:
    loc = " › ".join(p.strip() for p in parts if p and p.strip())
    return loc if len(loc) <= LOCATOR_MAX else loc[: LOCATOR_MAX - 1] + "…"


def desired_chunks(db: Session, course_id: int) -> list[dict]:
    """Các đoạn nên có của một khóa, dựng từ bài đang dùng và câu hỏi đang dùng."""
    rows: list[dict] = []
    lessons = db.scalars(
        select(Lesson)
        .join(Unit, Unit.id == Lesson.unit_id)
        .where(Unit.course_id == course_id, Lesson.status == "active")
        .options(selectinload(Lesson.skills))
        .order_by(Unit.position, Lesson.position)
    ).all()
    for lesson in lessons:
        skill_id = lesson.skills[0].id if len(lesson.skills) == 1 else None
        for piece in split_markdown(lesson.body):
            locator = _locator(lesson.title, piece.heading)
            rows.append(
                {
                    "course_id": course_id,
                    "lesson_id": lesson.id,
                    "question_id": None,
                    "skill_id": skill_id,
                    "source_type": "lesson",
                    "locator": locator,
                    "content": piece.text,
                }
            )
    lesson_title = {ls.id: ls.title for ls in lessons}
    # Câu trong ngân hàng luyện tập không gắn bài (lesson = null) nhưng gắn kỹ năng: kỹ năng chỉ
    # được dạy ở đúng một bài thì lời giải thuộc bài đó, để tìm theo bài và ưu tiên bài đang mở
    # không bỏ sót chúng
    taught: dict[int, list[int]] = {}
    for ls in lessons:
        for sk in ls.skills:
            taught.setdefault(sk.id, []).append(ls.id)
    lesson_of_skill = {sk: ids[0] for sk, ids in taught.items() if len(ids) == 1}
    questions = db.scalars(
        select(Question)
        .where(Question.course_id == course_id, Question.status == "active")
        .options(selectinload(Question.options), selectinload(Question.skill))
        .order_by(Question.id)
    ).all()
    for q in questions:
        if not q.explanation or not q.explanation.strip():
            continue
        body = question_text(
            q.content, [(o.label, o.content, o.is_correct) for o in q.options], q.explanation
        )
        lesson_id = q.lesson_id or lesson_of_skill.get(q.skill_id)
        where = lesson_title.get(lesson_id or 0) or q.skill.name
        rows.append(
            {
                "course_id": course_id,
                "lesson_id": lesson_id,
                "question_id": q.id,
                "skill_id": q.skill_id,
                "source_type": "explanation",
                "locator": _locator(where, "Lời giải bài tập"),
                "content": body,
            }
        )
    return _hashed(rows)


def desired_regulation_chunks(doc_dir: Path = REGULATION_DIR) -> list[dict]:
    """Các đoạn quy chế: mỗi file markdown một tài liệu (dòng '# ' đầu là tên), mỗi mục một đoạn."""
    return desired_doc_chunks(doc_dir, REGULATION)


def desired_doc_chunks(doc_dir: Path, source: str) -> list[dict]:
    """Các đoạn từ một thư mục markdown (quy chế, tuyển sinh), không thuộc khóa nào."""
    rows: list[dict] = []
    for path in sorted(doc_dir.glob("*.md")) if doc_dir.is_dir() else []:
        body = path.read_text(encoding="utf-8")
        title = next((ln[2:].strip() for ln in body.splitlines() if ln.startswith("# ")), path.stem)
        for piece in split_markdown(body):
            rows.append(
                {
                    "course_id": None,
                    "lesson_id": None,
                    "question_id": None,
                    "skill_id": None,
                    "source_type": source,
                    "locator": _locator(title, piece.heading),
                    "content": piece.text,
                }
            )
    return _hashed(rows)


def _hashed(rows: list[dict]) -> list[dict]:
    for r in rows:
        r["content_hash"] = content_hash(
            r["source_type"],
            str(r["lesson_id"]),
            str(r["question_id"]),
            str(r["skill_id"]),
            r["locator"],
            r["content"],
        )
    return rows


def sync_course(db: Session, course_id: int, embedder: Embedder | None) -> dict:
    """Đồng bộ kho tri thức của một khóa: thêm đoạn mới, xóa đoạn cũ, nhúng đoạn chưa có vector.

    Đoạn không đổi giữ nguyên vector. Trả số đoạn thêm / xóa / nhúng. Người gọi commit.
    """
    return _sync(db, course_id, desired_chunks(db, course_id), embedder)


def sync_regulations(
    db: Session, embedder: Embedder | None, doc_dir: Path = REGULATION_DIR
) -> dict:
    """Đồng bộ kho quy chế học vụ với các file trong data/advising/docs. Người gọi commit."""
    return _sync(db, None, desired_regulation_chunks(doc_dir), embedder)


def sync_admissions(db: Session, embedder: Embedder | None, doc_dir: Path = ADMISSION_DIR) -> dict:
    """Đồng bộ kho tư vấn tuyển sinh với data/admissions/docs. Người gọi commit."""
    return _sync(db, None, desired_doc_chunks(doc_dir, ADMISSION), embedder, ADMISSION)


def _sync(
    db: Session,
    course_id: int | None,
    want: list[dict],
    embedder: Embedder | None,
    source: str = REGULATION,
) -> dict:
    have = {
        h: cid
        for cid, h in db.execute(
            select(KnowledgeChunk.id, KnowledgeChunk.content_hash).where(owner(course_id, source))
        ).all()
    }
    want_hashes = {r["content_hash"] for r in want}
    stale = [cid for h, cid in have.items() if h not in want_hashes]
    if stale:
        db.execute(delete(KnowledgeChunk).where(KnowledgeChunk.id.in_(stale)))
    seen: set[str] = set()
    new = []
    for r in want:
        if r["content_hash"] in have or r["content_hash"] in seen:
            continue
        seen.add(r["content_hash"])
        new.append(KnowledgeChunk(**r, status="active"))
    db.add_all(new)
    db.flush()
    if new:
        db.execute(
            update(KnowledgeChunk)
            .where(KnowledgeChunk.id.in_([c.id for c in new]))
            .values(
                search_text=func.to_tsvector(
                    text(f"'{TS_CONFIG}'::regconfig"),
                    KnowledgeChunk.locator + " " + KnowledgeChunk.content,
                )
            )
        )
    embedded = embed_missing(db, course_id, embedder, source=source) if embedder else 0
    return {"added": len(new), "removed": len(stale), "embedded": embedded, "total": len(want)}


def embed_input(locator: str, content: str) -> str:
    return f"{locator}\n{content}"


def embed_missing(
    db: Session,
    course_id: int | None,
    embedder: Embedder,
    progress=None,
    source: str = REGULATION,
) -> int:
    """Nhúng các đoạn chưa có vector hoặc nhúng bằng model khác (course_id None: kho quy chế).
    Commit sau mỗi lô để chạy lại được giữa chừng (máy chỉ CPU nhúng vài phút)."""
    todo = db.execute(
        select(KnowledgeChunk.id, KnowledgeChunk.locator, KnowledgeChunk.content)
        .where(
            owner(course_id, source),
            (KnowledgeChunk.embed_model.is_(None)) | (KnowledgeChunk.embed_model != embedder.model),
        )
        .order_by(KnowledgeChunk.id)
    ).all()
    done = 0
    for i in range(0, len(todo), EMBED_BATCH):
        batch = todo[i : i + EMBED_BATCH]
        vectors = embedder.embed([embed_input(loc, c) for _, loc, c in batch])
        for (cid, _, _), vec in zip(batch, vectors, strict=True):
            db.execute(
                update(KnowledgeChunk)
                .where(KnowledgeChunk.id == cid)
                .values(embedding=_normalize(vec), embed_model=embedder.model)
            )
        db.commit()
        done += len(batch)
        if progress:
            progress(done, len(todo))
    return done


def _normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / norm for x in vec]


WORD_RE = re.compile(r"\w+", re.UNICODE)
# Hư từ hay gặp trong câu hỏi: tìm OR mà giữ chúng thì đoạn nào cũng khớp, xếp hạng bị nhiễu
STOPWORDS = frozenset(
    "là và của các những cho với để trong một khi này đó nào gì làm sao tại vì thế có được thì "
    "mình bạn ra vào lại rồi cũng nếu muốn hãy giúp ở từ theo đã sẽ đang hay hoặc nhé ạ à ơi "
    "nhưng mà nên cần phải bị về như thì".split()
)


def keyword_ranking(
    db: Session, course_ids: list[int], query: str, limit: int, source: str | None = None
) -> list[int]:
    """Xếp hạng theo từ khóa: khớp BẤT KỲ từ nào (OR), đoạn khớp nhiều từ hơn đứng trước."""
    words = sorted(
        {w for w in (x.lower() for x in WORD_RE.findall(query)) if len(w) > 1} - STOPWORDS
    )
    if not words:
        return []
    tsq = func.to_tsquery(text(f"'{TS_CONFIG}'::regconfig"), " | ".join(words))
    # Chia điểm cho độ dài đoạn (cờ 2 của ts_rank_cd): không chia thì đoạn dài lặp nhiều lần từ
    # chung ("truy vấn", "câu") luôn thắng đoạn ngắn nói đúng ý câu hỏi
    rank = func.ts_rank_cd(KnowledgeChunk.search_text, tsq, 2)
    return list(
        db.scalars(
            select(KnowledgeChunk.id)
            .where(
                scope_filter(course_ids, source),
                KnowledgeChunk.status == "active",
                KnowledgeChunk.search_text.op("@@")(tsq),
            )
            .order_by(rank.desc(), KnowledgeChunk.id)
            .limit(limit)
        )
    )


def vector_ranking(
    db: Session,
    course_ids: list[int],
    query_vec: list[float],
    model: str,
    limit: int,
    source: str | None = None,
) -> list[tuple[int, float]]:
    """Cosine giữa câu hỏi và mọi đoạn của các khóa (đã lọc), trả (id, điểm) cao nhất."""
    q = _normalize(query_vec)
    rows = db.execute(
        select(KnowledgeChunk.id, KnowledgeChunk.embedding).where(
            scope_filter(course_ids, source),
            KnowledgeChunk.status == "active",
            KnowledgeChunk.embed_model == model,
        )
    ).all()
    scored = [
        (cid, sum(a * b for a, b in zip(q, vec, strict=False)))
        for cid, vec in rows
        if vec and len(vec) == len(q)
    ]
    scored.sort(key=lambda x: (-x[1], x[0]))
    return scored[:limit]


def fuse(rankings: list[list[int]], boost: set[int] | None = None) -> dict[int, float]:
    """Reciprocal Rank Fusion: mỗi bảng xếp hạng góp 1/(k + hạng)."""
    scores: dict[int, float] = {}
    for ranking in rankings:
        for rank, cid in enumerate(ranking, start=1):
            scores[cid] = scores.get(cid, 0.0) + 1.0 / (RRF_K + rank)
    for cid in boost or ():
        if cid in scores:
            scores[cid] += LESSON_BOOST / (RRF_K + 1)
    return scores


def search(
    db: Session,
    course_ids: list[int],
    query: str,
    k: int,
    embedder: Embedder | None,
    lesson_id: int | None = None,
    min_similarity: float = 0.0,
    regulation: bool = False,
    source: str | None = None,
) -> list[Hit]:
    """Top-k đoạn liên quan nhất (regulation=True hoặc source='regulation': kho quy chế;
    source='admission': kho tuyển sinh). Vector lỗi thì vẫn trả kết quả theo từ khóa."""
    source = source or (REGULATION if regulation else None)
    if (not course_ids and not source) or not query.strip():
        return []
    rankings = [keyword_ranking(db, course_ids, query, CANDIDATES, source)]
    if embedder is not None:
        try:
            qvec = embedder.embed([query])[0]
            vec = vector_ranking(db, course_ids, qvec, embedder.model, CANDIDATES, source)
            rankings.append([cid for cid, sim in vec if sim >= min_similarity])
        except AiError as e:
            log.warning("Không nhúng được câu hỏi, chỉ tìm theo từ khóa: %s", e)
    boost: set[int] = set()
    if lesson_id is not None:
        candidate_ids = {cid for r in rankings for cid in r}
        if candidate_ids:
            boost = set(
                db.scalars(
                    select(KnowledgeChunk.id).where(
                        KnowledgeChunk.id.in_(candidate_ids), KnowledgeChunk.lesson_id == lesson_id
                    )
                )
            )
    scores = fuse(rankings, boost)
    top = sorted(scores, key=lambda cid: (-scores[cid], cid))[:k]
    if not top:
        return []
    chunks = {
        c.id: c for c in db.scalars(select(KnowledgeChunk).where(KnowledgeChunk.id.in_(top))).all()
    }
    return [
        Hit(
            id=cid,
            course_id=chunks[cid].course_id,
            lesson_id=chunks[cid].lesson_id,
            source_type=chunks[cid].source_type,
            locator=chunks[cid].locator,
            content=chunks[cid].content,
            score=round(scores[cid], 5),
        )
        for cid in top
        if cid in chunks
    ]
