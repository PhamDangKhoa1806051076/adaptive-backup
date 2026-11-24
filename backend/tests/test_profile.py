"""Hồ sơ người học (bản AI sẽ đọc) và script tạo học viên mẫu."""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models.content import Course, Lesson, Question, QuestionOption, Skill
from app.models.user import User
from app.modules.practice import service as practice_service
from app.modules.practice.schemas import AnswerIn, StartSessionIn
from app.modules.profile.builder import build_profile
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
    assert p["profile_version"] == 1 and p["goal"] is None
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
    # Cả behavior và skills đều loại câu bỏ qua: median([15, 18, 20]) = 18.0
    assert p["behavior"]["median_answer_sec"] == 18.0
    assert noun_p["median_answer_sec"] == 18.0
    assert p["activity"]["sessions"]["submitted"] == 1
    assert p["activity"]["active_days_7d"] == 1
    assert p["activity"]["max_day_share_7d"] == 1.0
    assert p["goal"]["days_left"] in (29, 30, 31)
    assert p["recent_sessions"][0]["answered"] == 6
    assert p["recent_sessions"][0]["rapid_guesses"] == 2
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
    # Cùng một kiểu bẫy: luôn chọn phương án sai đầu tiên của mỗi câu
    assert tense["frequent_wrong_choices"]
    for w in tense["frequent_wrong_choices"]:
        q = db.scalar(select(Question).where(Question.code == w["question"]))
        first_wrong = db.scalar(
            select(QuestionOption.label)
            .where(QuestionOption.question_id == q.id, QuestionOption.is_correct.is_(False))
            .order_by(QuestionOption.label)
            .limit(1)
        )
        assert w["chosen"] == first_wrong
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
    assert p["hocdon"]["activity"]["active_days_7d"] == 1
    assert p["hocdon"]["activity"]["max_day_share_7d"] == 1.0
    assert p["hocdon"]["activity"]["sessions"]["total"] >= 8
    assert p["tuavideo"]["behavior"]["video_seeks"] >= 5
    assert p["tuavideo"]["behavior"]["avg_video_watched_percent"] <= 35

    # Chạy lại thì thay học viên mẫu cũ của khóa, không nhân đôi
    simulate_learners.simulate(db, "toeic", today=today, personas=simulate_learners.PERSONAS[:1])
    sims = db.scalars(select(User).where(User.email.like("sim-%"))).all()
    assert [u.email for u in sims] == ["sim-vung@example.com"]


def test_frequent_wrong_choices_prefers_most_recent_on_tie(db, auth, toeic):
    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    noun = db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))
    t0 = datetime(2026, 11, 10, 8, 0, tzinfo=UTC)
    s = practice_service.start_session(
        db,
        user,
        StartSessionIn(course_id=toeic.id, mode="practice", skill_id=noun.id, size=4),
        now=t0,
    )
    wrong_codes = []
    for i, q in enumerate(s.questions):
        opts = db.scalars(select(QuestionOption).where(QuestionOption.question_id == q.id)).all()
        wrong = next(o for o in opts if not o.is_correct)
        practice_service.answer(
            db,
            user,
            s.id,
            AnswerIn(question_id=q.id, selected_option_id=wrong.id, time_spent_ms=10000),
            now=t0 + timedelta(minutes=i + 1),
        )
        wrong_codes.append(db.get(Question, q.id).code)
    practice_service.finish(db, user, s.id, "submitted", now=t0 + timedelta(minutes=5))

    p = build_profile(db, user.id, toeic.id, now=t0 + timedelta(minutes=10))
    got = [w["question"] for w in _skill(p, "pos_noun")["frequent_wrong_choices"]]
    # Mỗi câu sai 1 lần: ưu tiên 3 câu sai gần nhất thay vì 3 câu cũ nhất
    assert got == [wrong_codes[3], wrong_codes[2], wrong_codes[1]]


def test_video_seek_and_watched_percent_metrics_in_profile(client, db, auth, toeic):
    lesson = db.scalar(select(Lesson).where(Lesson.code == "pos_noun_01"))
    client.post(
        f"/lessons/{lesson.id}/events",
        json={
            "events": [
                {"type": "open"},
                {"type": "play", "position_sec": 0},
                {"type": "play", "position_sec": 20},
                {"type": "play", "position_sec": 40},
                {"type": "seek", "position_sec": 400, "payload": {"from": 40}},
                {"type": "seek", "position_sec": 800, "payload": {"from": 400}},
                {"type": "complete"},
            ]
        },
        headers=auth,
    )
    p = client.get(f"/profile?course_id={toeic.id}", headers=auth).json()
    assert p["behavior"]["video_seeks"] == 2
    assert p["behavior"]["avg_video_watched_percent"] == round(100 * 40 / lesson.duration_sec)


def test_simulate_second_course_preserves_first_course(db):
    seed.seed(db)
    today = date(2026, 11, 21)
    subset = simulate_learners.PERSONAS[:2]
    users_toeic = simulate_learners.simulate(db, "toeic", today=today, personas=subset)
    users_sql = simulate_learners.simulate(db, "sql", today=today, personas=subset)

    assert users_toeic["vung"].id == users_sql["vung"].id
    toeic = db.scalar(select(Course).where(Course.code == "toeic"))
    sql = db.scalar(select(Course).where(Course.code == "sql"))
    now = datetime(2026, 11, 21, 5, 0, tzinfo=UTC)
    assert (
        build_profile(db, users_toeic["vung"].id, toeic.id, now=now)["activity"]["sessions"][
            "total"
        ]
        > 0
    )
    assert (
        build_profile(db, users_sql["vung"].id, sql.id, now=now)["activity"]["sessions"]["total"]
        > 0
    )
    sims = db.scalars(select(User).where(User.email.like("sim-%"))).all()
    assert len(sims) == 2
