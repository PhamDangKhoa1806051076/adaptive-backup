"""Tư vấn học vụ: bộ tính GPA, nợ môn, cải thiện, cảnh báo; API /advising; kho quy chế; chat."""

import json

import pytest
from sqlalchemy import select

from app.models.ai import TutorMessage
from app.models.knowledge import KnowledgeChunk
from app.modules.advising import calc, finance
from app.modules.advising.rules import load_curriculum, load_rules, parse_curriculum
from app.modules.ai.client import HashEmbedder
from app.modules.tutor import knowledge, service
from app.modules.tutor.knowledge import Hit

R = load_rules()
C = load_curriculum()
U = {"email": "sv@test.com", "password": "matkhau123", "full_name": "Sinh viên"}


def row(term, code, score):
    s = C.subjects[code]
    return calc.GradeRow(code, s.title, s.credits, term, score)


NOMON = [
    row(1, "MAT101", 3.2),
    row(1, "POL101", 6.0),
    row(1, "CMP1074", 5.3),
    row(2, "COS120", 3.0),
    row(2, "MAT101", 4.6),
    row(2, "OOP201", 5.0),
]


# --- Bộ tính (không cần database) --------------------------------------------------------------


def test_grade_scale_and_classification_follow_rules_file():
    assert (R.grade(8.5).letter, R.grade(8.44).letter, R.grade(3.95).letter) == ("A", "B+", "D")
    assert R.grade(3.9).letter == "F" and not R.passed(3.9) and R.passed(4.0)
    assert R.classify(3.2) == "Giỏi" and R.classify(3.19) == "Khá"
    assert R.min10_for(3.5) == 8.0


def test_retake_counts_best_attempt_once_in_cumulative_gpa():
    s = calc.summarize(NOMON, R, C)
    # MAT101 lấy lần 2 (4.6 → D, 1.0); COS120 F; tổng 15 tín chỉ có điểm
    # (1.0 + 2.0 + 1.5 + 0 + 1.5) * 3 / 15
    assert s["gpa"] == 1.2
    assert s["graded_credits"] == 15 and s["earned_credits"] == 12 and s["debt_credits"] == 3
    assert s["current_term"] == 2 and s["year"] == 1
    assert [t["gpa"] for t in s["terms"]] == [1.17, 0.83]


def test_latest_policy_takes_last_attempt():
    rules = load_rules.__wrapped__()
    rules = rules.__class__(**{**rules.__dict__, "retake_policy": "latest"})
    finals = calc.final_attempts([row(1, "ENC", 8.0), row(2, "ENC", 6.0)], rules)
    assert finals["ENC"].score10 == 6.0


def test_debt_lists_transitively_blocked_subjects_most_blocking_first():
    rows = [*NOMON, row(3, "CMP172", 3.5)]
    debts = calc.summarize(rows, R, C)["debts"]
    assert [d["code"] for d in debts] == ["COS120", "CMP172"]
    assert debts[0]["blocks"] == ["COS135", "COS136", "SWE301", "PRJ401"]
    assert debts[0]["blocks_direct"] == ["COS135"] and debts[0]["course"] == "cos120"
    assert debts[1]["blocks"] == ["CMP174"]


def test_improvements_rank_by_gpa_gain():
    rows = [row(1, "MAT101", 5.0), row(1, "CMP1074", 9.0), row(1, "POL101", 6.6)]
    imp = calc.summarize(rows, R, C)["improvements"]
    assert [i["code"] for i in imp] == ["MAT101"]  # C+ (2.5) không dưới ngưỡng 2.5
    assert imp[0]["gpa_gain"] == pytest.approx(3 * (3.5 - 1.5) / 9, abs=0.01)
    assert imp[0]["target_min10"] == 8.0


def test_warnings_for_low_cumulative_gpa_and_near_term_gpa():
    s = calc.summarize(NOMON, R, C)
    codes = {(w["code"], w["level"]) for w in s["warnings"]}
    # năm 1: tích lũy 1.2 không dưới 1.2 nhưng sát; học kỳ 2: 0.83 < 1.0
    assert ("cumulative_gpa", "near") in codes
    assert ("term_gpa", "warning") in codes
    assert s["warnings"][0]["level"] == "warning"


def test_failed_ratio_and_debt_credit_warnings():
    rows = [row(1, "MAT101", 2.0), row(1, "POL101", 3.0), row(1, "CMP1074", 7.0)]
    codes = {w["code"] for w in calc.summarize(rows, R, C)["warnings"] if w["level"] == "warning"}
    assert "failed_ratio" in codes
    assert "debt_credits" not in codes  # 6 tín chỉ nợ, ngưỡng 24


def test_next_subjects_need_passed_prerequisites():
    nxt = {n["code"] for n in calc.summarize(NOMON, R, C)["next_subjects"]}
    assert {"CMP175", "CMP172", "ENC", "MAT102"} <= nxt
    assert "COS135" not in nxt  # COS120 chưa đạt


def test_simulate_retake_and_target_gpa():
    sim = calc.simulate(NOMON, R, C, target_gpa=2.5, retakes=[("COS120", 7.0)])
    assert sim["gpa_before"] == 1.2 and sim["gpa_after"] == 1.8  # F → B (3.0) trên 15 tín chỉ
    assert sim["earned_after"] == 15
    t = sim["target"]
    # đã đạt 15 tc, 27 điểm; cần (2.5*120 - 27) / 105
    assert t["remaining_credits"] == 105 and t["needed_avg4"] == pytest.approx(2.6, abs=0.01)
    assert t["feasible"] and t["needed_min10"] == 7.0


def test_simulate_impossible_target():
    rows = [row(1, "MAT101", 0.0)] * 1
    t = calc.simulate(rows, R, C, target_gpa=4.0)["target"]
    assert t["feasible"] is True  # chưa đạt môn nào: vẫn có thể 4.0 nếu học lại toàn A
    low = [calc.GradeRow(f"X{i}", "Môn", 3, 1, 4.0) for i in range(30)]
    t = calc.simulate(low, R, C, target_gpa=3.6)["target"]
    assert not t["feasible"] and t["best_possible"] < 3.6


def test_curriculum_rejects_unknown_prerequisite():
    with pytest.raises(ValueError):
        parse_curriculum(
            {
                "program": "x",
                "total_credits": 10,
                "subjects": [
                    {
                        "code": "A1",
                        "title": "A",
                        "credits": 3,
                        "semester": 1,
                        "prerequisites": ["Z9"],
                    }
                ],
            }
        )


def test_unknown_gpa_numbers_are_flagged():
    profile = {"GPA tích lũy (thang 4)": "1.28", "mục tiêu": "cần trung bình 2.60"}
    hits = [Hit(1, None, None, "regulation", "Quy chế", "dưới 1,2 năm thứ nhất", 0.1)]
    flags = service.unknown_numbers("GPA 1.28, cần 2,60, ngưỡng 1,2 và 2.95 nữa", profile, hits)
    assert flags == ["Số 2.95 không có trong số liệu hệ thống tính."]


# --- Tài chính (không cần database) ------------------------------------------------------------

F = finance.load_finance()
THIEUTIEN = [
    row(1, "MAT101", 7.0),
    row(1, "POL101", 6.5),
    row(1, "CMP1074", 7.2),
    row(2, "ENC", 6.8),
    row(2, "MAT102", 6.0),
    row(2, "COS120", 3.8),
    row(2, "OOP201", 7.5),
]


def test_finance_plans_put_debt_first_and_price_by_credit():
    s = calc.summarize(THIEUTIEN, R, C)
    saving, full = finance.plan_next_term(s, F, C)
    assert saving["subjects"][0]["code"] == "COS120"
    assert saving["subjects"][0]["kind"] == "Học lại"
    assert saving["credits"] == F.min_credits and full["credits"] == F.max_credits
    assert saving["fee"] == F.min_credits * F.price_per_credit
    assert full["fee"] == F.max_credits * F.price_per_credit
    # còn 102 tín chỉ: 14 tín chỉ/kỳ là 8 kỳ, 25 tín chỉ/kỳ là 5 kỳ
    assert s["remaining_credits"] == 102
    assert (saving["terms_to_graduate"], full["terms_to_graduate"]) == (8, 5)
    assert saving["remaining_after"] == 88


def test_finance_plan_never_exceeds_remaining_credits():
    s = {**calc.summarize(THIEUTIEN, R, C), "remaining_credits": 6}
    saving, full = finance.plan_next_term(s, F, C)
    assert saving["credits"] == 9 and saving["other_credits"] == 0  # 3 môn có sẵn, không bù thêm
    assert full["terms_to_graduate"] == 1 and full["remaining_after"] == 0


def test_retake_factor_raises_fee_of_debt_only():
    fin = finance.parse_finance(
        {
            "price_per_credit": 1000,
            "retake_factor": 1.5,
            "min_credits_per_term": 3,
            "max_credits_per_term": 6,
            "scholarship": {"name": "x", "min_term_gpa": 2.5, "min_term_credits": 14},
        }
    )
    saving, full = finance.plan_next_term(calc.summarize(THIEUTIEN, R, C), fin, C)
    assert [(p["code"], p["fee"]) for p in saving["subjects"]] == [("COS120", 4500)]
    assert [(p["code"], p["fee"]) for p in full["subjects"]] == [("COS120", 4500), ("CMP172", 3000)]


def test_scholarship_check_lists_each_failed_condition():
    sch = finance.scholarship_check(calc.summarize(THIEUTIEN, R, C), F)
    assert sch["term"] == 2 and not sch["eligible"]
    assert [c["ok"] for c in sch["conditions"]] == [False, False, False]
    assert sch["conditions"][0]["value"] == "1.88"
    good = [row(1, "MAT101", 8.0), row(1, "POL101", 8.0)]
    sch = finance.scholarship_check(calc.summarize(good, R, C), F)
    assert [c["ok"] for c in sch["conditions"]] == [True, True, False]  # mới 6 tín chỉ
    assert finance.scholarship_check(calc.summarize([], R, C), F) is None


def test_finance_rejects_min_above_max():
    with pytest.raises(ValueError):
        finance.parse_finance(
            {
                "price_per_credit": 1,
                "min_credits_per_term": 20,
                "max_credits_per_term": 14,
                "scholarship": {"name": "x", "min_term_gpa": 2.5, "min_term_credits": 14},
            }
        )


# --- Database, API, kho quy chế, chat ------------------------------------------------------------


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


def test_grades_crud_and_summary_api(client):
    h = _register(client)
    assert client.get("/advising/grades", headers=h).json() == []
    for term, code, score in [(1, "cmp1074", 5.3), (2, "COS120", 3.0)]:
        r = client.post(
            "/advising/grades",
            json={"subject_code": code, "term": term, "score10": score},
            headers=h,
        )
        assert r.status_code == 201, r.text
    body = r.json()
    assert body["subject_code"] == "COS120" and body["letter"] == "F" and not body["passed"]
    assert body["credits"] == 3 and body["in_curriculum"]
    dup = client.post(
        "/advising/grades", json={"subject_code": "COS120", "term": 2, "score10": 5}, headers=h
    )
    assert dup.status_code == 409
    other = client.post(
        "/advising/grades", json={"subject_code": "GDTC1", "term": 1, "score10": 8}, headers=h
    )
    assert other.status_code == 422  # môn ngoài chương trình cần tên và tín chỉ
    ok = client.post(
        "/advising/grades",
        json={
            "subject_code": "GDTC1",
            "title": "Giáo dục thể chất",
            "credits": 1,
            "term": 1,
            "score10": 8,
        },
        headers=h,
    )
    assert ok.status_code == 201 and not ok.json()["in_curriculum"]

    s = client.get("/advising/summary", headers=h).json()
    assert s["debts"][0]["code"] == "COS120" and "COS135" in s["debts"][0]["blocks"]
    assert s["debts"][0]["course_id"] is None  # chưa seed khóa nào

    r = client.patch(f"/advising/grades/{body['id']}", json={"score10": 7}, headers=h)
    assert r.json()["letter"] == "B"
    assert client.get("/advising/summary", headers=h).json()["debts"] == []
    assert client.delete(f"/advising/grades/{body['id']}", headers=h).status_code == 204

    sim = client.post(
        "/advising/simulate",
        json={"target_gpa": 3.2, "retakes": [{"code": "CMP1074", "score10": 9}]},
        headers=h,
    ).json()
    assert sim["gpa_after"] > sim["gpa_before"] and sim["target"]["remaining_credits"] > 0

    cur = client.get("/advising/curriculum", headers=h).json()
    assert cur["total_credits"] == 120 and any(s["code"] == "PRJ401" for s in cur["subjects"])


def test_finance_api(client):
    h = _register(client)
    for r in THIEUTIEN:
        client.post(
            "/advising/grades",
            json={"subject_code": r.subject_code, "term": r.term, "score10": r.score10},
            headers=h,
        )
    f = client.get("/advising/finance", headers=h).json()
    assert [p["key"] for p in f["plans"]] == ["saving", "full"]
    assert f["fee_difference"] == f["plans"][1]["fee"] - f["plans"][0]["fee"] > 0
    assert f["scholarship"]["eligible"] is False and f["price_per_credit"] == F.price_per_credit


def test_cannot_touch_other_users_grades(client):
    h = _register(client)
    gid = client.post(
        "/advising/grades", json={"subject_code": "ENC", "term": 1, "score10": 6}, headers=h
    ).json()["id"]
    client.post("/auth/register", json={**U, "email": "khac@test.com"})
    tok = client.post("/auth/login", data={"username": "khac@test.com", "password": U["password"]})
    h2 = {"Authorization": f"Bearer {tok.json()['access_token']}"}
    assert (
        client.patch(f"/advising/grades/{gid}", json={"score10": 9}, headers=h2).status_code == 404
    )
    assert client.delete(f"/advising/grades/{gid}", headers=h2).status_code == 404


def test_regulations_sync_is_incremental_and_searchable(db, tmp_path):
    (tmp_path / "a.md").write_text(
        "# Quy chế thử\n\n## Học lại\n\nHọc phần điểm F phải đăng ký học lại.\n\n"
        "## Cảnh báo\n\nĐiểm trung bình tích lũy dưới 1,2 bị cảnh báo học tập.\n",
        encoding="utf-8",
    )
    stats = knowledge.sync_regulations(db, HashEmbedder(), tmp_path)
    db.commit()
    assert stats["added"] == 2 and stats["embedded"] == 2
    chunk = db.scalar(select(KnowledgeChunk).where(KnowledgeChunk.locator.like("%Học lại")))
    assert chunk.course_id is None and chunk.source_type == "regulation"
    assert knowledge.sync_regulations(db, None, tmp_path)["added"] == 0
    hits = knowledge.search(db, [], "bị cảnh báo học tập", 2, HashEmbedder(), regulation=True)
    assert hits and hits[0].locator == "Quy chế thử › Cảnh báo"
    assert (
        knowledge.search(db, [1], "cảnh báo học tập", 2, None) == []
    )  # kho khóa không lẫn quy chế


def test_real_regulation_docs_load():
    rows = knowledge.desired_regulation_chunks()
    assert len(rows) >= 10
    assert all(r["source_type"] == "regulation" and r["course_id"] is None for r in rows)
    assert any("Cảnh báo học tập" in r["locator"] for r in rows)


def test_advising_chat_uses_transcript_and_regulations(client, db):
    knowledge.sync_regulations(db, HashEmbedder())
    db.commit()
    h = _register(client)
    for term, code, score in [(1, "CMP1074", 5.3), (2, "COS120", 3.0), (2, "OOP201", 6.0)]:
        client.post(
            "/advising/grades",
            json={"subject_code": code, "term": term, "score10": score},
            headers=h,
        )
    r = client.post(
        "/tutor/chat",
        json={"scope": "advising", "message": "Mình nợ môn COS120 thì phải học lại thế nào?"},
        headers=h,
    )
    assert r.status_code == 200
    ev = _events(r)
    kinds = [k for k, _ in ev]
    assert kinds[0] == "meta" and kinds[-1] == "done"
    sources = ev[0][1]["sources"]
    assert sources and all(
        s["course_id"] is None and s["source_type"] == "regulation" for s in sources
    )
    answer = "".join(d["text"] for k, d in ev if k == "delta")
    assert "COS120" in answer and "COS135" in answer  # môn đang chặn lấy từ bộ tính
    assert ev[-1][1]["flags"] == []

    hist = client.get("/tutor/messages", params={"scope": "advising"}, headers=h).json()
    assert hist["scope"] == "advising" and [m["role"] for m in hist["messages"]] == [
        "learner",
        "assistant",
    ]
    rows = db.scalars(select(TutorMessage)).all()
    assert all(m.lesson_id is None and m.track_id is None for m in rows)
    assert client.delete("/tutor/messages", params={"scope": "advising"}, headers=h).json() == {
        "deleted": 2
    }


def test_profile_has_precomputed_gpa_for_improvements(client, db):
    """AI không tự quy đổi thang 10 sang GPA: hồ sơ có sẵn GPA sau khi cải thiện, khớp bộ tính."""
    from app.models.user import User
    from app.modules.advising.profile import advising_profile

    h = _register(client)
    grades = [(1, "MAT101", 5.2), (1, "CMP1074", 8.6), (2, "COS120", 7.8), (2, "OOP201", 8.4)]
    for term, code, score in grades:
        client.post(
            "/advising/grades",
            json={"subject_code": code, "term": term, "score10": score},
            headers=h,
        )
    user = db.scalar(select(User).where(User.email == U["email"]))
    improve = advising_profile(db, user)["gợi ý cải thiện điểm"]
    mat = next(i for i in improve if i["môn"].startswith("MAT101"))
    sim = calc.simulate([row(t, c, x) for t, c, x in grades], R, C, retakes=[("MAT101", 8.0)])
    gain = sim["gpa_after"] - sim["gpa_before"]
    assert mat["nếu chỉ cải thiện riêng môn này"]["cải thiện đạt 8 (B+)"] == (
        f"MAT101 đạt 8: GPA tích lũy từ {sim['gpa_before']:.2f} thành {sim['gpa_after']:.2f} "
        f"(tăng {gain:.2f}), "
        f"xếp loại vẫn tính theo GPA tích lũy: {R.classify(sim['gpa_after'])}"
    )
    assert set(mat["nếu chỉ cải thiện riêng môn này"]) == {
        "cải thiện đạt 7 (B)",
        "cải thiện đạt 8 (B+)",
        "cải thiện đạt 8.5 (A)",
    }


def test_profile_has_finance_section(client, db):
    from app.models.user import User
    from app.modules.advising.profile import advising_profile

    h = _register(client)
    for r in THIEUTIEN:
        client.post(
            "/advising/grades",
            json={"subject_code": r.subject_code, "term": r.term, "score10": r.score10},
            headers=h,
        )
    user = db.scalar(select(User).where(User.email == U["email"]))
    fin = advising_profile(db, user)["tài chính"]
    saving, full = fin["phương án Tiết kiệm"], fin["phương án Đủ tải"]
    assert saving["học phí ước tính kỳ tới"] == "14.000.000 đ"
    assert full["học phí ước tính kỳ tới"] == "25.000.000 đ"
    assert saving["các môn"][0].startswith("COS120") and "học lại" in saving["các môn"][0]
    assert fin["chênh lệch học phí kỳ tới giữa 2 phương án"] == "11.000.000 đ"
    sch = fin["xét Học bổng khuyến khích học tập (mẫu) theo học kỳ 2"]
    assert sch["kết quả"] == "chưa đạt"


def test_advising_chat_without_transcript_asks_to_enter_grades(client):
    h = _register(client)
    r = client.post(
        "/tutor/chat", json={"scope": "advising", "message": "GPA của mình?"}, headers=h
    )
    answer = "".join(d["text"] for k, d in _events(r) if k == "delta")
    assert "chưa nhập bảng điểm" in answer
