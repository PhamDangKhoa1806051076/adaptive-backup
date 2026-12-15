"""Gia sư trò chuyện: cắt đoạn, kho tri thức (tìm kiếm lai), API /tutor có lịch sử và stream."""

import json
import os

import httpx
import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models.ai import AiRun, TutorMessage
from app.models.content import Course, Lesson, Unit
from app.models.knowledge import KnowledgeChunk
from app.modules.ai.client import AiError, FakeClient, HashEmbedder, OllamaEmbedder
from app.modules.tutor import knowledge, service
from app.modules.tutor.chunking import split_markdown
from app.modules.tutor.knowledge import Hit
from scripts import seed

U = {"email": "hoc@test.com", "password": "matkhau123", "full_name": "Người học"}


# --- Không cần database ------------------------------------------------------------------------


def test_split_markdown_by_section_keeps_code_block_whole():
    body = (
        "# Tiêu đề bài\n\nMở đầu bài học đủ dài để thành một đoạn riêng, nói về mục tiêu.\n\n"
        "## 1. Cú pháp\n\nGiải thích cú pháp.\n\n```sql\nSELECT *\n\nFROM t;\n```\n\n"
        "## 2. Tóm tắt\n\nÝ chính.\n"
    )
    pieces = split_markdown(body)
    assert [p.heading for p in pieces] == ["", "1. Cú pháp", "2. Tóm tắt"]
    assert "Tiêu đề bài" not in pieces[0].text
    assert "SELECT *\n\nFROM t;" in pieces[1].text  # dòng trống trong code không cắt đoạn


def test_split_markdown_packs_long_section_and_merges_tiny_tail():
    para = "Câu văn mẫu. " * 30  # ~390 ký tự
    body = "## Mục dài\n\n" + "\n\n".join([para] * 5) + "\n\nngắn"
    pieces = split_markdown(body, max_chars=900)
    assert len(pieces) == 3
    assert all(len(p.text) <= 900 + 10 for p in pieces)
    assert pieces[-1].text.endswith("ngắn")  # đoạn đuôi quá ngắn được gộp, không đứng riêng


def test_rrf_fusion_rewards_agreement_and_lesson_boost():
    scores = knowledge.fuse([[1, 2, 3], [3, 1]], boost={2})
    assert scores[1] > scores[3] > scores[2] or scores[1] > scores[2]
    assert scores[1] == pytest.approx(1 / 61 + 1 / 62)
    assert scores[2] == pytest.approx(1 / 62 + 0.5 / 61)


def test_hash_embedder_is_normalized_and_lexical():
    e = HashEmbedder()
    a, b, c = e.embed(["LEFT JOIN giữ mọi dòng", "LEFT JOIN giữ dòng bên trái", "UNION ALL"])
    dot = lambda x, y: sum(i * j for i, j in zip(x, y, strict=True))  # noqa: E731
    assert dot(a, a) == pytest.approx(1.0)
    assert dot(a, b) > dot(a, c)


def test_fake_stream_rebuilds_full_answer():
    client = FakeClient(default=lambda m: "Xin chào  bạn,\nmình là gia sư.")
    assert "".join(client.chat_stream([{"role": "user", "content": "hi"}])) == (
        "Xin chào  bạn,\nmình là gia sư."
    )
    assert client.last is not None


def _hit(i, course_id=1):
    return Hit(i, course_id, None, "lesson", f"Bài {i}", "nội dung", 0.1)


def test_check_answer_flags_fake_citation_and_unknown_course_code():
    scope = service.Scope(kind="track", title="HTTT", course_ids=[1], codes={1: "CMP1074"})
    citations, flags = service.check_answer(
        "Học CMP1074 trước [1], rồi tới CMP9999 [3].", [_hit(1), _hit(2)], scope
    )
    assert [c["cited"] for c in citations] == [True, False]
    assert citations[0]["label"] == "CMP1074 · Bài 1"
    assert "Trích nguồn [3] không có thật." in flags
    assert "Nhắc mã môn CMP9999 không có trong mục tiêu này." in flags


def test_fake_reply_uses_retrieved_section_and_weak_skill():
    scope = service.Scope(kind="lesson", title="JOIN", course_ids=[1], lesson_id=1, course_id=1)
    hits = [Hit(1, 1, 1, "lesson", "JOIN › 2. Cú pháp", "INNER JOIN chỉ giữ dòng khớp.", 0.1)]
    profile = {"kỹ năng của bài": [{"kỹ năng": "JOIN", "mức nắm vững": "Mới làm"}]}
    msgs = service.build_messages(scope, profile, [], hits, "INNER JOIN là gì?")
    answer = service.fake_reply(msgs)
    assert "JOIN › 2. Cú pháp" in answer and "[1]" in answer
    assert "INNER JOIN chỉ giữ dòng khớp" in answer
    assert "**JOIN** còn yếu" in answer


def test_history_is_trimmed_and_starts_with_question():
    scope = service.Scope(kind="lesson", title="X", course_ids=[1], lesson_id=1, course_id=1)
    history = [
        TutorMessage(role="assistant", content="trả lời cũ"),
        TutorMessage(role="learner", content="hỏi " + "x" * 2000),
        TutorMessage(role="assistant", content="đáp"),
    ]
    msgs = service.build_messages(scope, {}, history, [], "câu mới")
    assert [m["role"] for m in msgs] == ["system", "user", "assistant", "user"]
    assert len(msgs[1]["content"]) <= service.HISTORY_CHARS
    assert msgs[-1]["content"].endswith("Câu hỏi của người học: câu mới")


# --- Kho tri thức ------------------------------------------------------------------------------


@pytest.fixture
def courses(db):
    seed.seed(db, demo_users=False)
    db.commit()
    return {c.code: c for c in db.scalars(select(Course)).all()}


def test_sync_course_is_incremental_and_keeps_vectors(db, courses):
    sql = courses["sql"]
    emb = HashEmbedder()
    first = knowledge.sync_course(db, sql.id, emb)
    db.commit()
    assert first["added"] == first["total"] == first["embedded"] > 100
    again = knowledge.sync_course(db, sql.id, emb)
    assert (again["added"], again["removed"], again["embedded"]) == (0, 0, 0)

    lesson = db.scalar(
        select(Lesson).join(Unit).where(Unit.course_id == sql.id).order_by(Lesson.id).limit(1)
    )
    lesson.body = lesson.body + "\n\n## Mục thêm\n\nNội dung mới thêm vào bài để kiểm tra."
    db.flush()
    changed = knowledge.sync_course(db, sql.id, emb)
    assert changed["added"] >= 1 and changed["embedded"] == changed["added"]
    assert changed["removed"] == changed["added"] - 1  # đoạn cuối cũ đổi nội dung, thêm 1 mục
    missing = db.scalar(
        select(KnowledgeChunk.id).where(
            KnowledgeChunk.course_id == sql.id, KnowledgeChunk.embedding.is_(None)
        )
    )
    assert missing is None


def test_bank_explanations_belong_to_the_lesson_that_teaches_their_skill(db, courses):
    """Câu ngân hàng không gắn bài: lời giải vẫn thuộc bài dạy kỹ năng của câu (khi chỉ một bài)."""
    rows = knowledge.desired_chunks(db, courses["sql"].id)
    explanations = [r for r in rows if r["source_type"] == "explanation"]
    assert explanations and all(r["lesson_id"] is not None for r in explanations)
    lesson = db.scalar(select(Lesson).where(Lesson.code == "sql_ddl_constraints_01"))
    mine = [r for r in explanations if r["lesson_id"] == lesson.id]
    assert mine and all(r["locator"].startswith(lesson.title) for r in mine)


def test_search_filters_by_course_and_falls_back_to_keywords(db, courses):
    sql, toeic = courses["sql"], courses["toeic"]
    for c in (sql, toeic):
        knowledge.sync_course(db, c.id, HashEmbedder())
    db.commit()
    hits = knowledge.search(db, [sql.id], "LEFT JOIN giữ lại dòng bên trái", 4, HashEmbedder())
    assert len(hits) == 4 and all(h.course_id == sql.id for h in hits)
    assert any("LEFT JOIN" in h.locator for h in hits)

    class Broken:
        model = "hash-256"

        def embed(self, texts):
            raise AiError("Ollama tắt")

    only_kw = knowledge.search(db, [sql.id], "LEFT JOIN", 3, Broken())
    assert only_kw and all("JOIN" in h.locator or "JOIN" in h.content for h in only_kw)
    assert knowledge.search(db, [toeic.id], "LEFT JOIN", 3, None) == [] or all(
        h.course_id == toeic.id for h in knowledge.search(db, [toeic.id], "LEFT JOIN", 3, None)
    )


def _ollama_has(model: str) -> bool:
    try:
        r = httpx.get(f"{settings.OLLAMA_URL}/api/tags", timeout=2)
        return any(m["name"].split(":")[0] == model for m in r.json()["models"])
    except (httpx.HTTPError, ValueError, KeyError):
        return False


@pytest.mark.skipif(
    os.environ.get("TUTOR_REAL_EMBED") != "1" or not _ollama_has(settings.AI_EMBED_MODEL),
    reason="Đặt TUTOR_REAL_EMBED=1 và tải bge-m3 để thử vector thật",
)
def test_real_bge_m3_finds_having_for_aggregate_filter_question(db, courses):
    """Vector thật (bge-m3) hiểu câu hỏi không chứa đúng từ khóa: lọc theo COUNT → HAVING."""
    sql = courses["sql"]
    emb = OllamaEmbedder()
    knowledge.sync_course(db, sql.id, emb)
    db.commit()
    hits = knowledge.search(
        db, [sql.id], "Muốn lọc các nhóm có số lượng nhân viên lớn hơn 5 thì làm sao?", 4, emb
    )
    assert any("HAVING" in h.content for h in hits)


# --- API /tutor --------------------------------------------------------------------------------


def _register(client) -> dict:
    client.post("/auth/register", json=U)
    r = client.post("/auth/login", data={"username": U["email"], "password": U["password"]})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _events(resp) -> list[tuple[str, dict]]:
    out = []
    for block in resp.text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], json.loads(lines["data"])))
    return out


@pytest.fixture
def indexed(db, courses):
    for c in courses.values():
        knowledge.sync_course(db, c.id, HashEmbedder())
    db.commit()
    return courses


def _join_lesson(db, course):
    return db.scalar(
        select(Lesson)
        .join(Unit)
        .where(Unit.course_id == course.id, Lesson.title.like("%LEFT JOIN%"))
        .limit(1)
    )


def test_lesson_chat_streams_cites_and_keeps_history(client, db, indexed):
    h = _register(client)
    lesson = _join_lesson(db, indexed["sql"])
    body = {"scope": "lesson", "lesson_id": lesson.id, "message": "LEFT JOIN khác INNER JOIN?"}
    r = client.post("/tutor/chat", json=body, headers=h)
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    ev = _events(r)
    assert ev[0][0] == "meta" and len(ev[0][1]["sources"]) == settings.TUTOR_TOP_K
    assert ev[0][1]["sources"][0]["lesson_id"] == lesson.id  # ưu tiên đoạn của chính bài
    deltas = [d["text"] for e, d in ev if e == "delta"]
    assert len(deltas) > 5
    kind, done = ev[-1]
    assert kind == "done" and done["flags"] == []
    assert done["citations"][0]["cited"] is True

    r2 = client.post("/tutor/chat", json={**body, "message": "còn RIGHT JOIN?"}, headers=h)
    assert _events(r2)[-1][0] == "done"

    hist = client.get(f"/tutor/messages?scope=lesson&lesson_id={lesson.id}", headers=h).json()
    assert hist["ai_mode"] == "fake"
    assert [m["role"] for m in hist["messages"]] == ["learner", "assistant"] * 2
    assert hist["messages"][1]["content"] == "".join(deltas).strip()
    assert hist["messages"][1]["citations"][0]["cited"] is True

    runs = db.scalars(select(AiRun).where(AiRun.task == "tutor").order_by(AiRun.id)).all()
    assert [r.status for r in runs] == ["ok", "ok"]
    assert runs[0].course_id == indexed["sql"].id and len(runs[0].chunk_ids) == 4
    assert runs[1].input["question"] == "còn RIGHT JOIN?"

    cleared = client.delete(f"/tutor/messages?scope=lesson&lesson_id={lesson.id}", headers=h)
    assert cleared.json() == {"deleted": 4}


def test_track_chat_uses_track_courses_and_matrix_profile(client, db, indexed):
    h = _register(client)
    r = client.post(
        "/tutor/chat",
        json={"scope": "track", "message": "Câu lệnh SELECT dùng để làm gì?"},
        headers=h,
    )
    ev = _events(r)
    meta, done = ev[0][1], ev[-1]
    assert done[0] == "done"
    labels = [s["label"] for s in meta["sources"]]
    assert labels and all(" · " in label for label in labels)  # nhãn có mã môn
    hist = client.get("/tutor/messages?scope=track", headers=h).json()
    assert len(hist["messages"]) == 2 and hist["track_code"]
    run = db.scalar(select(AiRun).where(AiRun.task == "tutor"))
    assert run.course_id is None and run.trigger == "chat_track"


def test_chat_requires_login_and_valid_input(client, db, indexed):
    assert client.post("/tutor/chat", json={"scope": "track", "message": "hi"}).status_code == 401
    h = _register(client)
    assert (
        client.post("/tutor/chat", json={"scope": "lesson", "message": "hi"}, headers=h).status_code
        == 422
    )
    too_long = {"scope": "track", "message": "x" * (settings.TUTOR_MAX_QUESTION + 1)}
    assert client.post("/tutor/chat", json=too_long, headers=h).status_code == 422
    missing = {"scope": "lesson", "lesson_id": 999999, "message": "hi"}
    assert client.post("/tutor/chat", json=missing, headers=h).status_code == 404


def test_model_failure_sends_error_event_and_logs_failed_run(client, db, indexed):
    h = _register(client)
    client.get("/tutor/messages?scope=track", headers=h)
    user = db.scalar(select(service.User).where(service.User.email == U["email"]))
    scope = service.resolve_scope(db, user, None, None)
    turn = service.prepare_turn(db, user, scope, "SELECT là gì?")

    class Down:
        model = "qwen3:4b-instruct"
        last = None

        def chat_stream(self, messages, **opts):
            raise AiError("Ollama tắt")
            yield  # pragma: no cover

    from tests.conftest import engine

    out = list(service.stream_turn(engine, turn, client=Down()))
    assert out[0].startswith("event: meta") and out[-1].startswith("event: error")
    db.expire_all()
    run = db.scalar(select(AiRun).where(AiRun.task == "tutor"))
    assert run.status == "failed" and run.errors == ["Ollama tắt"]
    roles = db.scalars(select(TutorMessage.role).order_by(TutorMessage.id)).all()
    assert roles == ["learner"]  # không lưu câu trả lời rỗng
    assert user.id not in service._busy  # đã nhả khóa: hỏi tiếp được ngay


def test_client_leaving_mid_answer_saves_partial_and_unlocks(client, db, indexed):
    """Đổi tab / bấm "Cuộc trò chuyện mới" giữa lúc đang trả lời: router phải đóng stream để lưu
    phần đã có và nhả khóa, không bắt người học chờ tới AI_TIMEOUT_SEC."""
    import anyio

    from app.modules.tutor.router import _closing
    from tests.conftest import engine

    h = _register(client)
    client.get("/tutor/messages?scope=track", headers=h)
    user = db.scalar(select(service.User).where(service.User.email == U["email"]))
    scope = service.resolve_scope(db, user, None, None)
    turn = service.prepare_turn(db, user, scope, "SELECT là gì?")
    fake = FakeClient(default=lambda _m: "SELECT lấy dữ liệu từ bảng [1] rồi lọc bằng WHERE.")

    async def leave_after_two_deltas():
        stream = _closing(service.stream_turn(engine, turn, client=fake))
        seen = []
        async for chunk in stream:
            seen.append(chunk)
            if sum(c.startswith("event: delta") for c in seen) == 2:
                break
        await stream.aclose()

    anyio.run(leave_after_two_deltas)
    assert user.id not in service._busy
    db.expire_all()
    run = db.scalar(select(AiRun).where(AiRun.task == "tutor"))
    assert run.errors == ["client_closed"]
    answers = db.scalars(select(TutorMessage).where(TutorMessage.role == "assistant")).all()
    assert [m.content for m in answers] == ["SELECT lấy"]

    # Đóng sau khi đã gửi "done" thì không lưu lần hai
    turn2 = service.prepare_turn(db, user, scope, "WHERE là gì?")
    gen = service.stream_turn(engine, turn2, client=fake)
    assert list(gen)[-1].startswith("event: done")
    gen.close()
    db.expire_all()
    assert len(db.scalars(select(AiRun).where(AiRun.task == "tutor")).all()) == 2


def test_auto_index_on_startup_syncs_and_embeds_every_course(db, courses):
    from app.modules.tutor import indexer
    from tests.conftest import engine

    first = indexer.index_all(engine)
    assert first["added"] > 900 and first["embedded"] == first["added"]
    assert indexer.index_all(engine) == {"added": 0, "removed": 0, "embedded": 0}


def test_auto_index_without_embedding_model_keeps_keyword_search(db, courses, monkeypatch):
    from app.modules.tutor import indexer
    from tests.conftest import engine

    class Missing:
        model = "bge-m3"

        def embed(self, texts):
            raise AiError("model 'bge-m3' not found")

    monkeypatch.setattr(indexer, "get_embedder", lambda: Missing())
    stats = indexer.index_all(engine)
    assert stats["added"] > 900 and stats["embedded"] == 0
    assert knowledge.search(db, [courses["sql"].id], "HAVING", 2, None)


@pytest.mark.parametrize(
    "text",
    [
        "Học lại [CMP172] trước.",
        "Dùng `d[some key]` nhé.",
        "```\nSELECT [Order Details] FROM t\n```",
    ],
)
def test_tidy_citations_keeps_course_codes_and_code(text):
    assert service.tidy_citations(text) == text


def test_tidy_citations_drops_numbers_past_the_sources():
    labels = ["Học phí › Gia hạn", "Học bổng", "Giảm tín chỉ"]
    text = "Ôn trước khi học lại [5]. Gia hạn học phí [1], học bổng [2][3]."
    assert service.tidy_citations(text, labels) == (
        "Ôn trước khi học lại. Gia hạn học phí [1], học bổng [2][3]."
    )
    assert service.tidy_citations("Xem [5].") == "Xem [5]."  # không có danh sách: giữ nguyên
