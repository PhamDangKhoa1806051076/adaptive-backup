"""Hồ sơ người học (bản AI sẽ đọc) và script tạo học viên mẫu."""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models.content import Course, Lesson, QuestionOption, Skill
from app.models.user import User
from app.modules.profile.builder import PROFILE_VERSION, build_profile
from scripts import seed, simulate_learners


def _login(client, email, password):
    r = client.post("/auth/login", data={"username": email, "password": password})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def auth(client, db):
    seed.seed(db)
    return _login(client, "hocvien@example.com", "hocvien123")


@pytest.fixture
def toeic(db, auth):
    return db.scalar(select(Course).where(Course.code == "toeic"))


def _skill(profile, code):
    return next(s for s in profile["skills"] if s["skill"] == code)


def test_empty_profile_says_no_data(client, auth, toeic):
    r = client.get(f"/profile?course_id={toeic.id}", headers=auth)
    assert r.status_code == 200
    p = r.json()
    assert p["profile_version"] == PROFILE_VERSION and p["goal"] is None
    assert [s["skill"] for s in p["skills"]] == ["pos_noun", "pos_adverb", "verb_tense_basic"]
    assert all(s["sample"] == "none" and s["correct_rate"] is None for s in p["skills"])
    assert all(lesson["state"] == "not_started" for lesson in p["lessons"])
    assert p["activity"]["sessions"]["total"] == 0
    assert _skill(p, "pos_adverb")["prerequisites"] == []


def test_profile_counts_real_answers_only(client, db, auth, toeic):
    client.put(
        f"/courses/{toeic.id}/goal",
        json={
            "target_percent": 80,
            "exam_date": (date.today() + timedelta(days=30)).isoformat(),
            "daily_minutes": 30,
        },
        headers=auth,
    )
    noun = db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))
    s = client.post(
        "/practice/sessions",
        json={"course_id": toeic.id, "mode": "practice", "skill_id": noun.id, "size": 6},
        headers=auth,
    ).json()
    plan = [  # (đúng?, thời gian ms, bỏ qua?)
        (True, 15000, False),
        (True, 20000, False),
        (False, 18000, False),
        (True, 900, False),  # đoán mò: không tính
        (False, 900, False),  # đoán mò: không tính
        (None, 12000, True),  # bỏ qua: tính là sai
    ]
    wrong_option = None
    for q, (correct, ms, skip) in zip(s["questions"], plan, strict=True):
        opts = db.scalars(select(QuestionOption).where(QuestionOption.question_id == q["id"])).all()
        if skip:
            chosen = None
        elif correct:
            chosen = next(o for o in opts if o.is_correct).id
        else:
            chosen = next(o for o in opts if not o.is_correct).id
            wrong_option = wrong_option or db.get(QuestionOption, chosen)
        client.post(
            f"/practice/sessions/{s['id']}/answers",
            json={"question_id": q["id"], "selected_option_id": chosen, "time_spent_ms": ms},
            headers=auth,
        )
    client.post(f"/practice/sessions/{s['id']}/finish", json={}, headers=auth)

    p = client.get(f"/profile?course_id={toeic.id}", headers=auth).json()
    noun_p = _skill(p, "pos_noun")
    assert noun_p["answers"] == 4 and noun_p["rapid_guesses_excluded"] == 2
    assert noun_p["correct_rate"] == 0.5 and noun_p["sample"] == "low"
    assert noun_p["skipped"] == 1
    wrong = noun_p["frequent_wrong_choices"][0]
    assert wrong["chosen"] == wrong_option.label
    assert wrong["why_wrong"] == wrong_option.rationale[:200]
    assert p["behavior"]["rapid_guess_rate"] == 0.4  # 2 trên 5 câu có chọn
    assert p["activity"]["sessions"]["submitted"] == 1
    assert p["activity"]["active_days_7d"] == 1
    assert p["goal"]["days_left"] in (29, 30, 31)
    assert p["recent_sessions"][0]["answered"] == 6
    assert p["data_quality"]["rapid_guesses_excluded"] == 2


def test_lesson_state_in_profile(client, db, auth, toeic):
    lesson = db.scalar(select(Lesson).where(Lesson.code == "pos_noun_01"))
    client.post(
        f"/lessons/{lesson.id}/events",
        json={"events": [{"type": "open"}, {"type": "play", "position_sec": 0}]},
        headers=auth,
    )
    p = client.get(f"/profile?course_id={toeic.id}", headers=auth).json()
    state = next(x for x in p["lessons"] if x["lesson"] == "pos_noun_01")
    assert (state["state"], state["watched_percent"]) == ("opened", 0)


def test_teacher_sees_learner_profile_but_learner_cannot(client, db, auth, toeic):
    learner = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    teacher = _login(client, "giangvien@example.com", "giangvien123")
    url = f"/courses/{toeic.id}/learners/{learner.id}/profile"
    r = client.get(url, headers=teacher)
    assert r.status_code == 200 and r.json()["learner"]["id"] == learner.id
    assert client.get(url, headers=auth).status_code == 403
    teacher_user = db.scalar(select(User).where(User.email == "giangvien@example.com"))
    url = f"/courses/{toeic.id}/learners/{teacher_user.id}/profile"
    assert client.get(url, headers=teacher).status_code == 404


def test_sample_learners_show_their_patterns(db):
    """Mỗi kiểu học viên mẫu phải lộ ra đúng đặc điểm trong hồ sơ (bộ ca thử cho AI)."""
    seed.seed(db)
    today = date(2026, 11, 21)
    users = simulate_learners.simulate(db, "toeic", today=today)
    course = db.scalar(select(Course).where(Course.code == "toeic"))

    now = datetime(2026, 11, 21, 5, 0, tzinfo=UTC)  # 12:00 giờ Việt Nam
    p = {k: build_profile(db, u.id, course.id, now=now) for k, u in users.items()}

    assert all(s["correct_rate"] >= 0.75 for s in p["vung"]["skills"])
    assert p["doanmo"]["behavior"]["rapid_guess_rate"] >= 0.3
    tense = _skill(p["saikhainiem"], "verb_tense_basic")
    assert tense["correct_rate"] <= 0.35
    assert _skill(p["saikhainiem"], "pos_noun")["correct_rate"] >= 0.75
    # Cùng một kiểu bẫy: luôn chọn phương án sai đầu tiên
    assert {w["chosen"] for w in tense["frequent_wrong_choices"]} == {"A"}
    assert tense["repeated_wrong"]["questions"] >= 2
    assert tense["repeated_wrong"]["same_choice"] == tense["repeated_wrong"]["questions"]
    assert p["bodo"]["activity"]["sessions"]["abandon_rate"] >= 0.5
    assert p["xaonhang"]["behavior"]["focus_lost_per_session"] >= 0.5
    assert p["chamchac"]["behavior"]["median_answer_sec"] >= 45
    assert p["chamchac"]["behavior"]["hint_rate"] >= 0.2
    assert any(
        s["recent_correct_rate"] is not None
        and s["recent_correct_rate"] >= s["correct_rate"] + 0.15
        for s in p["tienbo"]["skills"]
    )
    assert all(s["sample"] in ("none", "low") for s in p["moi"]["skills"])
    assert p["bohoc"]["activity"]["days_since_last_active"] >= 9
    assert p["bohoc"]["goal"]["days_left"] == 18

    # Chạy lại thì thay học viên mẫu cũ, không nhân đôi
    simulate_learners.simulate(db, "toeic", today=today, personas=simulate_learners.PERSONAS[:1])
    sims = db.scalars(select(User).where(User.email.like("sim-%"))).all()
    assert [u.email for u in sims] == ["sim-vung@example.com"]
