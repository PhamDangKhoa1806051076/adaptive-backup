"""Tư vấn tuyển sinh: dữ liệu mẫu, đối chiếu điểm, gợi ý ngành theo sở thích, kho 'admission'."""

import json

import pytest
from sqlalchemy import func, select

from app.core.config import settings
from app.models.ai import AiRun, TutorMessage
from app.modules.admissions import calc, chat
from app.modules.admissions.data import load_catalog
from app.modules.admissions.schemas import CheckIn
from app.modules.ai.client import HashEmbedder
from app.modules.tutor import knowledge

CAT = load_catalog()


# --- Bộ tính (không cần database) --------------------------------------------------------------


def test_catalog_links_programs_to_track_vectors():
    assert [p.track for p in CAT.programs] == ["cnpm", "httt", "mang", "an_ninh_mang"]
    assert all(len(p.vector) == 7 for p in CAT.programs)
    assert CAT.years[-1] == 2026 and set(CAT.combos) == {"A00", "A01", "D01", "D07"}


def test_priority_points_taper_from_22_5():
    assert calc.priority_points(20.0, "KV1", "UT2", CAT) == 1.75  # dưới ngưỡng: cộng đủ
    # (30 − 24) / 7,5 × 0,75 = 0,6
    assert calc.priority_points(24.0, "KV1", "", CAT) == 0.6
    assert calc.priority_points(30.0, "KV1", "UT1", CAT) == 0.0
    assert calc.priority_points(25.0, "KV3", "", CAT) == 0.0
    with pytest.raises(ValueError):
        calc.priority_points(20.0, "KV9", "", CAT)


def test_check_scores_compares_with_latest_cutoff():
    r = calc.check_scores(CAT, "A01", [8, 8, 8], "KV1")
    assert (r["raw_total"], r["priority"], r["total"], r["year"]) == (24.0, 0.6, 24.6, 2026)
    rows = {p["code"]: p for p in r["programs"]}
    assert [p["code"] for p in r["programs"]] == ["TS-MMT", "TS-HTTT", "TS-CNPM", "TS-ANM"]
    assert rows["TS-CNPM"]["cutoff"] == 23.5 and rows["TS-CNPM"]["diff"] == 1.1
    assert rows["TS-CNPM"]["chance"] == "high"
    assert rows["TS-ANM"]["diff"] == 0.6 and rows["TS-ANM"]["chance"] == "consider"
    assert rows["TS-ANM"]["trend"] == {
        "years": [2024, 2025, 2026],
        "values": [22.0, 23.0, 24.0],
        "change": 2.0,
        "direction": "tăng",
    }
    assert r["not_accepting"] == []


def test_check_scores_lists_programs_not_taking_combo():
    r = calc.check_scores(CAT, "D01", [7, 7, 7])
    assert r["total"] == 21.0
    assert {p["code"]: p["chance"] for p in r["programs"]} == {
        "TS-HTTT": "consider",  # 21 − 22 = −1: vẫn trong ±1
        "TS-CNPM": "low",
    }
    assert [p["code"] for p in r["not_accepting"]] == ["TS-MMT", "TS-ANM"]


@pytest.mark.parametrize(
    "combo, scores", [("X99", [5, 5, 5]), ("A00", [5, 5]), ("A00", [5, 5, 11])]
)
def test_check_scores_rejects_bad_input(combo, scores):
    with pytest.raises(ValueError):
        calc.check_scores(CAT, combo, scores)


def test_interest_match_ranks_by_cosine():
    cnpm = list(CAT.program("TS-CNPM").vector)
    ranked = calc.interest_match(CAT, [int(x) for x in cnpm])
    assert ranked[0]["code"] == "TS-CNPM" and ranked[0]["match"] == 100
    assert "lập trình" in ranked[0]["reasons"]
    net = calc.interest_match(CAT, [1, 1, 0, 0, 5, 5, 2])
    assert [r["code"] for r in net[:2]] == ["TS-MMT", "TS-ANM"]
    assert net[0]["reasons"] == ["mạng máy tính", "bảo mật"]
    assert all(r["match"] == 0 for r in calc.interest_match(CAT, [0] * 7))
    with pytest.raises(ValueError):
        calc.interest_match(CAT, [3] * 6)


# --- Kho tri thức tuyển sinh -------------------------------------------------------------------


def test_admission_docs_sync_separately_from_regulations(db, tmp_path):
    (tmp_path / "a.md").write_text(
        "# Tuyển sinh thử\n\n## Điểm chuẩn\n\nĐiểm chuẩn ngành mẫu.\n", encoding="utf-8"
    )
    stats = knowledge.sync_admissions(db, HashEmbedder(), tmp_path)
    db.commit()
    assert stats["added"] == 1 and stats["embedded"] == 1
    hits = knowledge.search(db, [], "điểm chuẩn", 3, HashEmbedder(), source=knowledge.ADMISSION)
    assert hits and all(h.source_type == "admission" and h.course_id is None for h in hits)
    assert knowledge.search(db, [], "điểm chuẩn", 3, None, regulation=True) == []
    # đồng bộ quy chế không xoá kho tuyển sinh
    knowledge.sync_regulations(db, None, tmp_path / "trong")
    db.commit()
    assert knowledge.sync_admissions(db, None, tmp_path)["added"] == 0


def test_real_admission_docs_load():
    rows = knowledge.desired_doc_chunks(knowledge.ADMISSION_DIR, knowledge.ADMISSION)
    assert len(rows) >= 15
    assert any("Điểm ưu tiên" in r["locator"] for r in rows)


def test_compare_total_without_combo_compares_every_program():
    r = calc.compare_total(CAT, None, 24)
    assert r["scores"] is None and r["subjects"] == [] and r["not_accepting"] == []
    assert {p["code"]: p["diff"] for p in r["programs"]} == {
        "TS-MMT": 3.0,
        "TS-HTTT": 2.0,
        "TS-CNPM": 0.5,
        "TS-ANM": 0.0,
    }
    with pytest.raises(ValueError):
        calc.compare_total(CAT, "A01", 31)


# --- Chatbot tuyển sinh: đọc điểm trong câu hỏi, hậu kiểm số -----------------------------------


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Em được 24 điểm A01 có đỗ không?", ("A01", 24.0)),
        ("em thi khối d01 được 22,5đ thì sao", ("D01", 22.5)),
        ("Được 25.25 điểm thì vào ngành nào?", (None, 25.25)),
        ("Ngành CNPM học gì?", (None, None)),
        ("Toán em 8 điểm, tổ hợp X99", (None, None)),  # 8 < 10: điểm môn, không phải tổng
    ],
)
def test_parse_question_reads_combo_and_total(text, expected):
    assert chat.parse_question(CAT, text) == expected


def test_question_check_prefers_question_then_page_check():
    page = CheckIn(combo="A01", scores=[8, 8, 8], area="KV1")
    assert chat.question_check(CAT, "Em được 21 điểm D01?", page)["total"] == 21.0
    r = chat.question_check(CAT, "Vậy em nên chọn ngành nào?", page)
    assert r["total"] == 24.6 and r["priority"] == 0.6
    assert chat.question_check(CAT, "Học phí bao nhiêu?", None) is None
    data = chat.admission_data(CAT, r)
    assert data["kết quả đối chiếu điểm"]["điểm xét tuyển"] == 24.6
    assert data["kết quả đối chiếu điểm"]["tóm tắt"] == {
        "Khả năng cao": "Mạng máy tính, Hệ thống thông tin, Công nghệ phần mềm",
        "Cân nhắc": "An ninh mạng",
        "Khả năng thấp": "không có",
    }
    assert len(data["ngành"]) == 4


def test_unknown_scores_flags_invented_decimals_only():
    pool = '{"điểm chuẩn mẫu": 23.5, "điểm xét tuyển": 24.6} vay 8 triệu'
    assert chat.unknown_scores("Điểm 24,6 so với 23,5 là cao hơn 1,1; năm 2026.", pool) == []
    assert chat.unknown_scores("Điểm chuẩn khoảng 25,75 điểm.", pool) == [
        "Số 25,75 không có trong số liệu hệ thống tính."
    ]


# --- API công khai -----------------------------------------------------------------------------


def _events(resp) -> list[tuple[str, dict]]:
    out = []
    for block in resp.text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], json.loads(lines["data"])))
    return out


def test_public_programs_check_interest_need_no_login(client):
    p = client.get("/admissions/programs").json()
    assert "Số liệu mẫu" in p["note"] and p["ai_mode"] == "fake"
    cnpm = next(x for x in p["programs"] if x["code"] == "TS-CNPM")
    assert [y["score"] for y in cnpm["cutoffs"]["thpt"]] == [22.5, 23.0, 23.5]
    assert len(p["questions"]) == 7 and p["questions"][4]["label"] == "mạng máy tính"

    r = client.post("/admissions/check", json={"combo": "A01", "scores": [8, 8, 8], "area": "KV1"})
    assert r.status_code == 200 and r.json()["total"] == 24.6
    bad = client.post("/admissions/check", json={"combo": "A01", "scores": [8, 8, 8], "area": "X"})
    assert bad.status_code == 422

    r = client.post("/admissions/interest", json={"answers": [1, 1, 0, 0, 5, 5, 2]})
    assert r.json()["programs"][0]["code"] == "TS-MMT"
    assert client.post("/admissions/interest", json={"answers": [1, 2]}).status_code == 422


@pytest.fixture
def admission_docs(db):
    knowledge.sync_admissions(db, HashEmbedder())
    db.commit()


def test_admission_chat_streams_checked_numbers_and_logs_anonymous_run(client, db, admission_docs):
    r = client.post("/admissions/chat", json={"message": "Em được 24 điểm A01 có đỗ không?"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    ev = _events(r)
    assert ev[0][0] == "meta" and ev[0][1]["sources"]
    assert all(s["source_type"] == "admission" for s in ev[0][1]["sources"])
    answer = "".join(d["text"] for e, d in ev if e == "delta")
    assert "Công nghệ phần mềm (TS-CNPM): điểm chuẩn mẫu 23.5, chênh +0.5" in answer
    assert "số liệu mẫu" in answer
    kind, done = ev[-1]
    assert kind == "done" and done["flags"] == [] and done["citations"][0]["cited"] is True

    history = [
        {"role": "user", "content": "Em được 24 điểm A01 có đỗ không?"},
        {"role": "assistant", "content": answer},
    ]
    r2 = client.post("/admissions/chat", json={"message": "Học phí bao nhiêu?", "history": history})
    assert _events(r2)[-1][0] == "done"

    runs = db.scalars(select(AiRun).where(AiRun.trigger == "chat_admission").order_by(AiRun.id))
    runs = runs.all()
    assert [(x.user_id, x.status) for x in runs] == [(None, "ok"), (None, "ok")]
    assert runs[0].input["check"]["điểm xét tuyển"] == 24.0
    assert runs[1].input["history_len"] == 2 and runs[1].input["check"] is None
    assert db.scalar(select(func.count()).select_from(TutorMessage)) == 0


def test_admission_chat_limits_length_history_and_one_answer_per_ip(client, admission_docs):
    long = "a" * (settings.ADMISSION_MAX_QUESTION + 1)
    assert client.post("/admissions/chat", json={"message": long}).status_code == 422
    many = [{"role": "user", "content": "hỏi"}] * 7
    body = {"message": "Học phí?", "history": many}
    assert client.post("/admissions/chat", json=body).status_code == 422

    chat.acquire("testclient")
    try:
        r = client.post("/admissions/chat", json={"message": "Học phí bao nhiêu?"})
        assert r.status_code == 429
    finally:
        chat.release("testclient")
    ok = client.post("/admissions/chat", json={"message": "Học phí bao nhiêu?"})
    assert ok.status_code == 200


def test_search_query_expands_program_abbreviation_and_skips_history():
    hist = [{"role": "user", "content": "Em được 24 điểm A01 có đỗ không?"}]
    assert chat.search_query(CAT, "Ngành CNPM học gì?", hist) == (
        "Ngành CNPM học gì? Công nghệ phần mềm"
    )
    assert chat.search_query(CAT, "Còn học phí?", hist).startswith("Em được 24 điểm")


def test_label_wording_is_tidied_and_promises_flagged():
    raw = "Bạn **khả năng cao đỗ** ngành MMT, khả năng thấp trúng tuyển ngành ANM."
    assert chat.tidy_answer(raw) == "Bạn **khả năng cao** ngành MMT, khả năng thấp ngành ANM."
    turn = chat.Turn("ip", "q", 0, [], [], 0, {}, "")
    _, flags = chat.check_answer("Với 24 điểm bạn chắc chắn đỗ CNPM.", turn)
    assert flags and "chắc chắn trúng tuyển" in flags[0]
    assert chat.check_answer("Ngành CNPM: cân nhắc.", turn)[1] == []
    for negated in ("Không đảm bảo đỗ, nên đặt thêm nguyện vọng.", "Chưa chắc chắn đỗ đâu."):
        assert chat.check_answer(negated, turn)[1] == []
