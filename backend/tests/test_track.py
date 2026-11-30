"""Tầng 1 định hướng đa môn: engine ma trận Gần – Xa, nạp data/tracks, API /tracks/*."""

from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.models.activity import LessonProgress
from app.models.ai import AiRun, SkillAssessment
from app.models.content import Course, Lesson, Skill, Unit
from app.models.track import CoursePrerequisite, Track, TrackAdvice, TrackCourse, UserTrack
from app.models.user import User
from app.modules.track import matrix
from app.modules.track.advisor import fingerprint, gather_signals, short_name
from app.modules.track.matrix import CourseIn, Prereq, Progress, compute, cosine
from app.modules.track.service import build_matrix
from scripts import seed

CODES = ("cmp1074", "cos120", "sql", "cos136", "cmp175", "cmp172", "cmp174", "toeic")
U = {"email": "sv@test.com", "password": "matkhau123", "full_name": "Sinh viên"}


# --- Engine (không cần database) ---------------------------------------------------------------


def test_cosine_basics():
    assert cosine([1, 2, 3], [2, 4, 6]) == pytest.approx(1.0)
    assert cosine([0, 0, 0], [1, 2, 3]) == 0.0
    assert cosine([1, 0], [0, 1]) == 0.0
    assert cosine([1, 2], [1, 2, 3]) == 0.0  # lệch số chiều


def _chain(progress_a=None, progress_b=None, weight_b=1.0):
    """Hai môn A → B (B cần A), vector trùng mục tiêu."""
    progress_a, progress_b = progress_a or Progress(), progress_b or Progress()
    v = [5, 0, 0, 0, 0, 0, 0]
    return compute(
        v,
        [
            CourseIn(1, weight=0.25, vector=v, position=1, progress=progress_a),
            CourseIn(2, weight=weight_b, vector=v, position=2, progress=progress_b),
        ],
        [Prereq(2, 1)],
    )


def _node(out, cid):
    return next(n for n in out.nodes if n.course_id == cid)


def test_prerequisite_inherits_importance_and_locks_dependent():
    out = _chain()
    a, b = _node(out, 1), _node(out, 2)
    # R(A) = 0.7·0.25 + 0.3·1 = 0.475, nhưng A mở khóa B (I = 1.0) nên thừa hưởng 0.92
    assert a.effective_importance == pytest.approx(0.92)
    assert b.effective_importance == pytest.approx(1.0)
    assert (a.ring, a.readiness, a.prereq_depth) == ("near", "ready", 0)
    assert (b.ring, b.readiness, b.prereq_depth) == ("mid", "locked", 1)
    assert b.missing_prerequisites == [1] and a.unlocks == [2]
    # D(B) = 0.55·(1 − 1) + 0.30·min(1, 1/2) + 0.15·(1 − 0)
    assert b.distance == pytest.approx(0.30)
    assert out.edges == [matrix.EdgeOut(1, 2, False)]
    assert [n.course_id for n in out.nodes] == [1, 2]  # near trước mid


def test_completing_prerequisite_unlocks_next_course():
    out = _chain(progress_a=Progress(mastery_ratio=0.7))
    a, b = _node(out, 1), _node(out, 2)
    assert (a.ring, a.readiness, a.distance) == ("completed", "completed", 0.0)
    assert (b.ring, b.readiness, b.prereq_depth) == ("near", "ready", 0)
    assert out.edges[0].satisfied is True
    assert out.nodes[-1].course_id == 1  # đã vững xếp cuối


def test_background_known_counts_as_completed_and_activity_means_in_progress():
    out = _chain(
        progress_a=Progress(is_background_known=True),
        progress_b=Progress(mastery_ratio=0.4, has_activity=True),
    )
    assert _node(out, 1).ring == "completed"
    b = _node(out, 2)
    assert b.readiness == "in_progress"
    assert b.distance == pytest.approx(round(0.15 * 0.6, 4))  # học dở kéo gần tâm


def test_mastery_below_threshold_is_not_completed():
    out = _chain(progress_a=Progress(mastery_ratio=0.69, has_activity=True))
    assert _node(out, 1).readiness == "in_progress"
    assert _node(out, 2).readiness == "locked"


def test_low_importance_course_lands_in_far_ring():
    v = [5, 0, 0, 0, 0, 0, 0]
    out = compute(v, [CourseIn(1, weight=0.05, vector=[0, 0, 0, 0, 0, 0, 5], position=1)], [])
    assert _node(out, 1).ring == "far"


def test_deep_chain_depth_and_angles_spread_within_ring():
    v = [1, 1, 1, 1, 1, 1, 1]
    courses = [CourseIn(i, weight=1.0, vector=v, position=i) for i in range(1, 5)]
    out = compute(v, courses, [Prereq(2, 1), Prereq(3, 2), Prereq(4, 3)])
    assert [_node(out, i).prereq_depth for i in range(1, 5)] == [0, 1, 2, 3]
    mids = [n for n in out.nodes if n.ring == "mid"]
    assert len({n.angle_deg for n in mids}) == len(mids) == 3
    assert all(0 <= n.angle_deg < 360 for n in out.nodes)


def test_slot_angles_keep_chains_together_and_root_on_top():
    # 1 → 2 → 3 và 1 → 4; 5 độc lập
    deps = {1: [2, 4], 2: [3], 3: [], 4: [], 5: []}
    angles = matrix.slot_angles([1, 2, 3, 4, 5], deps)
    assert angles[1] == 270  # gốc lớn nhất ở đỉnh
    assert len(set(angles.values())) == 5
    step = 360 / 5

    def gap(a, b):
        d = abs(angles[a] - angles[b]) % 360
        return min(d, 360 - d)

    assert gap(1, 2) == pytest.approx(step, abs=1) and gap(2, 3) == pytest.approx(step, abs=1)
    assert gap(1, 4) == pytest.approx(step, abs=1)


def test_cycle_is_rejected():
    v = [1, 0, 0, 0, 0, 0, 0]
    courses = [CourseIn(1, 1.0, v, 1), CourseIn(2, 1.0, v, 2)]
    with pytest.raises(ValueError):
        compute(v, courses, [Prereq(1, 2), Prereq(2, 1)])


def test_short_name():
    assert short_name("CMP1074 · Cơ sở lập trình", "CMP1074") == "Cơ sở lập trình"
    assert short_name("SQL thực chiến với PostgreSQL: Từ cơ bản", "COS135") == (
        "SQL thực chiến với PostgreSQL"
    )


# --- Dữ liệu data/tracks -----------------------------------------------------------------------


def test_tracks_data_is_valid_and_matches_spec():
    data = seed.load_tracks()
    assert data is not None
    assert set(data.courses) == set(CODES)
    assert [t["code"] for t in data.tracks] == [
        "cnpm",
        "httt",
        "mang",
        "an_ninh_mang",
        "backend",
        "frontend",
    ]
    for t in data.tracks:
        assert {c["course"] for c in t["courses"]} == set(CODES)
    by = {t["code"]: {c["course"]: c["importance"] for c in t["courses"]} for t in data.tracks}
    assert by["mang"]["cmp172"] == "core" and by["mang"]["cos136"] == "optional"
    assert by["frontend"]["cmp175"] == "core" and by["backend"]["cos136"] == "core"
    assert len(data.prerequisites) == 6


def test_cyclic_prerequisites_are_rejected(tmp_path):
    import json
    import shutil

    shutil.copytree(seed.TRACKS_DIR, tmp_path / "tracks")
    (tmp_path / "tracks" / "prerequisites.json").write_text(
        json.dumps(
            [
                {"course": "cos120", "prerequisite": "cmp1074"},
                {"course": "cmp1074", "prerequisite": "cos120"},
            ]
        )
    )
    with pytest.raises(ValueError, match="vòng lặp"):
        seed.load_tracks(tmp_path / "tracks")


# --- Database và API ---------------------------------------------------------------------------


def _courses(db, codes=CODES) -> dict[str, Course]:
    out = {}
    for code in codes:
        c = Course(code=code, title=f"Khóa {code}", status="published")
        db.add(c)
        out[code] = c
    db.flush()
    return out


@pytest.fixture
def world(db):
    courses = _courses(db)
    seed.write_tracks(db, seed.load_tracks())
    db.commit()
    return courses


def test_write_tracks_skips_missing_courses_and_is_idempotent(db, caplog):
    _courses(db, ("cmp1074", "sql", "toeic"))
    data = seed.load_tracks()
    seed.write_tracks(db, data)
    seed.write_tracks(db, data)
    db.commit()
    assert db.query(Track).count() == 6
    assert db.query(TrackCourse).count() == 6 * 3
    assert db.query(CoursePrerequisite).count() == 0  # chưa có cạnh nào đủ hai đầu
    assert "cos120" in caplog.text


def _register(client) -> dict:
    client.post("/auth/register", json=U)
    r = client.post("/auth/login", data={"username": U["email"], "password": U["password"]})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_tracks_require_login(client, world):
    assert client.get("/tracks").status_code == 401
    assert client.get("/tracks/matrix").status_code == 401


def test_list_tracks_and_default_matrix(client, world):
    h = _register(client)
    r = client.get("/tracks", headers=h).json()
    assert r["active_track_code"] is None
    cnpm = r["tracks"][0]
    assert (cnpm["code"], cnpm["core_count"], cnpm["total_courses"]) == ("cnpm", 4, 8)

    m = client.get("/tracks/matrix", headers=h).json()
    assert m["has_selected_track"] is False and m["is_preview"] is False
    assert m["track"]["code"] == "cnpm"
    by = {n["course_code"]: n for n in m["nodes"]}
    assert len(by) == 8 and len(m["edges"]) == 6
    assert (by["cmp1074"]["ring"], by["cmp1074"]["readiness"]) == ("near", "ready")
    assert by["sql"]["subject_code"] == "COS135" and by["sql"]["readiness"] == "locked"
    assert by["sql"]["prereq_depth"] == 2  # cần COS120, mà COS120 lại cần CMP1074
    assert [p["course_code"] for p in by["sql"]["missing_prerequisites"]] == ["cos120"]
    assert [u["course_code"] for u in by["sql"]["unlocks"]] == ["cos136"]
    assert m["summary"]["core_total"] == 4 and m["summary"]["completed_count"] == 0


def test_rings_change_with_track(client, world):
    h = _register(client)

    def rings(code):
        m = client.get("/tracks/matrix", params={"track_code": code}, headers=h).json()
        return {n["course_code"]: n["ring"] for n in m["nodes"]}

    mang, frontend = rings("mang"), rings("frontend")
    # Góc mỗi môn cố định giữa các mục tiêu: đổi hướng thì môn chỉ trượt gần / xa tâm
    angles = {
        code: {
            n["course_code"]: n["angle_deg"]
            for n in client.get("/tracks/matrix", params={"track_code": code}, headers=h).json()[
                "nodes"
            ]
        }
        for code in ("cnpm", "an_ninh_mang")
    }
    assert angles["cnpm"] == angles["an_ninh_mang"] and angles["cnpm"]["cmp1074"] == 270
    assert mang["cmp172"] == "mid" and mang["cos136"] == "far"
    assert frontend["cmp172"] == "far" and frontend["cmp175"] == "mid"
    # ENC (TOEIC) nhất quán ở Vòng 2 trên cả 4 chuyên ngành đại học, Vòng 3 ở vai trò nghề
    for major in ("cnpm", "httt", "mang", "an_ninh_mang"):
        assert rings(major)["toeic"] == "mid"
    for career in ("backend", "frontend"):
        assert rings(career)["toeic"] == "far"


def test_choose_track_and_preview_does_not_save(client, db, world):
    h = _register(client)
    r = client.put("/tracks/active", json={"track_code": "backend"}, headers=h)
    assert r.status_code == 200
    assert r.json()["active_track_code"] == "backend" and r.json()["is_preview"] is False

    preview = client.get("/tracks/matrix", params={"track_code": "frontend"}, headers=h).json()
    assert preview["is_preview"] is True and preview["track"]["code"] == "frontend"
    assert preview["active_track_code"] == "backend"
    assert client.get("/tracks", headers=h).json()["active_track_code"] == "backend"

    client.put("/tracks/active", json={"track_code": "httt"}, headers=h)
    assert db.query(UserTrack).count() == 1
    assert (
        client.put("/tracks/active", json={"track_code": "khong-co"}, headers=h).status_code == 404
    )
    assert (
        client.get("/tracks/matrix", params={"track_code": "khong-co"}, headers=h).status_code
        == 404
    )


def test_background_mark_unlocks_dependents(client, world):
    h = _register(client)
    pid = world["cmp1074"].id
    r = client.put(f"/tracks/courses/{pid}/background", json={"known": True}, headers=h)
    assert r.json() == {"course_id": pid, "known": True}
    m = client.get("/tracks/matrix", headers=h).json()
    by = {n["course_code"]: n for n in m["nodes"]}
    assert by["cmp1074"]["ring"] == "completed" and by["cmp1074"]["is_background_known"]
    assert by["cmp1074"]["mastery_ratio"] == 1.0
    assert by["cos120"]["ring"] == "near" and by["cmp175"]["ring"] == "near"
    assert all(e["satisfied"] for e in m["edges"] if e["from_subject_code"] == "CMP1074")

    client.put(f"/tracks/courses/{pid}/background", json={"known": False}, headers=h)
    m = client.get("/tracks/matrix", headers=h).json()
    assert {n["course_code"]: n["ring"] for n in m["nodes"]}["cmp1074"] == "near"
    assert (
        client.put("/tracks/courses/999999/background", json={"known": True}, headers=h).status_code
        == 404
    )


def _user(db) -> User:
    return db.scalar(select(User).where(User.email == U["email"]))


def test_progress_from_lessons_and_assessments(client, db, world):
    _register(client)
    user = _user(db)
    course = world["cmp1074"]
    unit = Unit(course_id=course.id, code="u1", title="C1", position=1)
    db.add(unit)
    db.flush()
    lessons = [
        Lesson(unit_id=unit.id, code=f"l{i}", title=f"B{i}", position=i, body="x", est_minutes=15)
        for i in (1, 2)
    ]
    skills = [Skill(course_id=course.id, code=f"s{i}", name=f"KN{i}", position=i) for i in (1, 2)]
    db.add_all(lessons + skills)
    db.flush()
    now = datetime.now(UTC)
    db.add(
        LessonProgress(
            user_id=user.id, lesson_id=lessons[0].id, completed_at=now, completed_via="manual"
        )
    )
    db.commit()

    by = {n.course_code: n for n in build_matrix(db, user).out.nodes}
    # Chỉ đọc bài: 0.35 · 1/2
    assert by["cmp1074"].mastery_ratio == round(0.35 * 0.5, 2)
    assert by["cmp1074"].readiness == "in_progress"
    assert (by["cmp1074"].completed_lessons, by["cmp1074"].total_lessons) == (1, 2)

    run = AiRun(user_id=user.id, course_id=course.id, task="mastery", trigger="x", status="ok")
    db.add(run)
    db.flush()
    for skill, level in zip(skills, ("mastered", "proficient"), strict=True):
        db.add(
            SkillAssessment(
                run_id=run.id,
                user_id=user.id,
                skill_id=skill.id,
                level=level,
                confidence="high",
                main_error="none",
                reason="r",
                evidence={},
            )
        )
    db.commit()
    by = {n.course_code: n for n in build_matrix(db, user).out.nodes}
    # 0.75 · (1.0 + 0.85)/2 + 0.25 · 1/2 = 0.81875 → vững, mở khóa COS120
    assert by["cmp1074"].mastery_ratio == pytest.approx(0.82)
    assert by["cmp1074"].ring == "completed"
    assert by["cos120"].ring == "near"


def test_advice_fallback_is_immediate_and_ai_cache_is_used(client, db, world):
    h = _register(client)
    r = client.get("/tracks/advice", headers=h)
    assert r.status_code == 200
    a = r.json()
    assert a["source"] == "fallback" and a["track_code"] == "cnpm"
    assert "CMP1074" in a["headline"]
    assert [f["subject_code"] for f in a["focus_now"]] == ["CMP1074"]
    assert a["warnings"] and "CMP1074" in a["warnings"][0]  # CMP175 cốt lõi còn chờ CMP1074
    assert "CMP172" in a["can_defer"]

    user = _user(db)
    out = build_matrix(db, user).out
    fp = fingerprint(out, gather_signals(db, user.id, out))
    db.add(
        TrackAdvice(
            user_id=user.id,
            track_id=out.track.id,
            fingerprint=fp,
            source="ai",
            model="qwen3:4b-instruct",
            content={
                "headline": "Bản AI",
                "focus_now": [],
                "warnings": [],
                "can_defer": "Chưa vội CMP174.",
            },
        )
    )
    db.commit()
    a = client.get("/tracks/advice", headers=h).json()
    assert (a["source"], a["headline"], a["model"]) == ("ai", "Bản AI", "qwen3:4b-instruct")

    # Dữ liệu đổi (đánh dấu nền tảng) thì bản AI cũ không còn khớp
    client.put(f"/tracks/courses/{world['cmp1074'].id}/background", json={"known": True}, headers=h)
    a = client.get("/tracks/advice", headers=h).json()
    assert a["source"] == "fallback"
    assert {f["subject_code"] for f in a["focus_now"]} <= {"COS120", "CMP175", "CMP172"}


# --- Cố vấn AI (AI giả, không gọi Ollama) -----------------------------------------------------


def test_ai_refresh_runs_in_background_and_is_cached(client, db, world):
    h = _register(client)
    r = client.post("/tracks/advice/refresh", headers=h)
    # TestClient chạy xong việc nền trước khi trả response
    assert r.status_code == 202 and r.json() == {"queued": True, "reason": "queued"}
    a = client.get("/tracks/advice", headers=h).json()
    assert (a["source"], a["model"], a["ai_pending"]) == ("ai", "fake", False)
    assert [f["subject_code"] for f in a["focus_now"]] == ["CMP1074"]
    assert client.post("/tracks/advice/refresh", headers=h).json()["reason"] == "up_to_date"
    # Xem thử mục tiêu khác: chưa có bản AI cho mục tiêu đó
    other = client.get("/tracks/advice", params={"track_code": "mang"}, headers=h).json()
    assert other["source"] == "fallback"


def _out(db, client):
    _register(client)
    user = _user(db)
    return user, build_matrix(db, user).out


def test_check_advice_rejects_unknown_codes_locked_focus_and_made_up_percent(client, db, world):
    import json

    from app.modules.track.advisor import check_advice

    _, out = _out(db, client)
    good = {
        "headline": "Học CMP1074 trước.",
        "focus_now": [{"subject_code": "CMP1074", "why": "Môn cốt lõi, bạn đang nắm 0%."}],
        "warnings": [],
        "can_defer": "Chưa vội CMP174.",
    }
    content, errors = check_advice(json.dumps(good), out)
    assert errors == [] and content["focus_now"][0]["course_id"] == world["cmp1074"].id

    bad = {
        **good,
        "headline": "Học XYZ999 và đạt 85% trong tuần.",
        "focus_now": [{"subject_code": "COS136", "why": "Rất hay."}],
    }
    content, errors = check_advice(json.dumps(bad), out)
    assert content is None
    assert any("XYZ999" in e for e in errors)
    assert any("85%" in e for e in errors)
    assert any("COS136" in e for e in errors)  # đang bị khóa
    assert check_advice("không phải json", out)[0] is None

    # Không cho lặp mã môn trong focus_now
    dup = {
        **good,
        "focus_now": [
            {"subject_code": "CMP1074", "why": "Lý do 1."},
            {"subject_code": "CMP1074", "why": "Lý do 2."},
        ],
    }
    assert any("trùng" in e for e in check_advice(json.dumps(dup), out)[1])

    # Phần trăm có trong nhận định hành vi (từ signals) được phép trích lại trong warnings
    sig = {"behaviors": [{"subject_code": "CMP1074", "summary": "47% câu bạn trả lời quá nhanh."}]}
    with_beh = {**good, "warnings": ["CMP1074: 47% câu trả lời quá nhanh."]}
    assert check_advice(json.dumps(with_beh), out, sig)[1] == []
    assert any("47%" in e for e in check_advice(json.dumps(with_beh), out)[1])


def test_check_advice_allows_empty_focus_when_all_courses_completed(client, db, world):
    import json

    from app.modules.track import advisor

    h = _register(client)
    for c in world.values():
        client.put(f"/tracks/courses/{c.id}/background", json={"known": True}, headers=h)
    user = _user(db)
    out = build_matrix(db, user).out
    assert all(n.ring == "completed" for n in out.nodes)

    reply = advisor.fake_reply(advisor.messages_for(advisor.advice_input(out, {})))
    content, errors = advisor.check_advice(reply, out)
    assert errors == [] and content["focus_now"] == []

    # Nếu vẫn cố nhét môn đã xong vào focus_now thì bị chặn
    bad = json.loads(reply)
    bad["focus_now"] = [{"subject_code": "CMP1074", "why": "Đã xong."}]
    assert advisor.check_advice(json.dumps(bad), out)[0] is None


def test_run_refresh_recomputes_fingerprint_and_handles_missing_user(client, db, world):
    from app.modules.ai.client import FakeClient
    from app.modules.track import advisor

    user, out = _out(db, client)
    reason, job = advisor.request_refresh(db, user, None)
    assert reason == "queued"
    # Người học đổi nền tảng giữa lúc việc nền chưa kịp chạy: kết quả lưu phải gắn fingerprint mới
    token = client.post(
        "/auth/login", data={"username": U["email"], "password": U["password"]}
    ).json()["access_token"]
    h = {"Authorization": f"Bearer {token}"}
    client.put(f"/tracks/courses/{world['cmp1074'].id}/background", json={"known": True}, headers=h)
    out_new = build_matrix(db, user).out
    sig_new = advisor.gather_signals(db, user.id, out_new)
    fp_new = advisor.fingerprint(out_new, sig_new)
    good = advisor.fake_reply(advisor.messages_for(advisor.advice_input(out_new, sig_new)))
    advisor.run_refresh(db.get_bind(), *job, client=FakeClient(replies=[good]))
    saved = db.scalar(select(TrackAdvice).order_by(TrackAdvice.id.desc()).limit(1))
    assert saved is not None and saved.fingerprint == fp_new
    assert client.get("/tracks/advice", headers=h).json()["source"] == "ai"

    # Người dùng không tồn tại: thoát êm, không lỗi
    advisor.run_refresh(db.get_bind(), 999_999, out.track.id, out.track.code, "x")


def test_run_refresh_fixes_once_then_falls_back_with_flag(client, db, world):
    import json

    from app.modules.ai.client import FakeClient
    from app.modules.track import advisor

    user, out = _out(db, client)
    bad = json.dumps({"headline": "", "focus_now": [], "warnings": [], "can_defer": ""})
    good = advisor.fake_reply(
        advisor.messages_for(advisor.advice_input(out, advisor.gather_signals(db, user.id, out)))
    )

    def run(replies):
        reason, job = advisor.request_refresh(db, user, None)
        assert reason == "queued"
        fake = FakeClient(replies=list(replies))
        advisor.run_refresh(db.get_bind(), *job, client=fake)
        return fake

    fake = run([bad, bad])
    assert len(fake.calls) == 2  # lần đầu + một lần sửa
    assert db.query(TrackAdvice).count() == 0

    r = client.post("/auth/login", data={"username": U["email"], "password": U["password"]}).json()
    h = {"Authorization": f"Bearer {r['access_token']}"}
    a = client.get("/tracks/advice", headers=h).json()
    assert a["source"] == "fallback" and a["ai_error"] is True

    fake = run([bad, good])
    assert len(fake.calls) == 2 and "chưa đạt" in fake.calls[1][-1]["content"]
    assert client.get("/tracks/advice", headers=h).json()["source"] == "ai"


def test_demo_accounts_match_the_demo_script(db):
    """3 tài khoản demo cho ra đúng bức tranh kịch bản trình bày (không cần chạy AI)."""
    from datetime import date

    from scripts import demo_tracks

    seed.seed(db, demo_users=False)
    users = {u.email: u for u in demo_tracks.create(db, date(2026, 12, 1), seed=7)}

    def rings(email):
        out = build_matrix(db, users[email]).out
        return out.track.code, {n.subject_code: n.ring for n in out.nodes}

    track, r = rings("demo-moi@example.com")
    assert track == "cnpm" and r["CMP1074"] == "near" and r["COS135"] == "mid"
    track, r = rings("demo-httt@example.com")
    assert track == "httt"
    assert r["CMP1074"] == r["COS120"] == "completed" and r["COS135"] == "near"
    assert r["COS136"] == "mid"
    track, r = rings("demo-backend@example.com")
    assert track == "backend" and r["COS135"] == "completed"
    assert r["CMP175"] == r["COS136"] == "near"
