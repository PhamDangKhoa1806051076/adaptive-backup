"""Phiên làm bài: mở phiên, trả lời, ghi thao tác, nộp/bỏ dở, đóng phiên quá hạn."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.models.activity import Attempt, LearningEvent, PracticeSession
from app.models.content import Course, Lesson, Question, QuestionOption, Skill
from app.models.user import Enrollment, User
from app.modules.practice import service
from app.modules.practice.schemas import AnswerIn, SessionEventIn, StartSessionIn
from scripts import seed


@pytest.fixture
def auth(client, db):
    seed.seed(db)
    r = client.post(
        "/auth/login", data={"username": "hocvien@example.com", "password": "hocvien123"}
    )
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def toeic(db, auth):
    return db.scalar(select(Course).where(Course.code == "toeic"))


@pytest.fixture
def noun(db, toeic):
    return db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))


def _start(client, auth, **body):
    return client.post("/practice/sessions", json=body, headers=auth)


def _options(db, question_id):
    opts = db.scalars(select(QuestionOption).where(QuestionOption.question_id == question_id)).all()
    right = next(o for o in opts if o.is_correct)
    wrong = next(o for o in opts if not o.is_correct)
    return right, wrong


def test_lesson_exercise_session_serves_lesson_questions_without_answers(client, db, auth, toeic):
    lesson = db.scalar(select(Lesson).where(Lesson.code == "pos_noun_01"))
    r = _start(client, auth, course_id=toeic.id, mode="lesson_exercise", lesson_id=lesson.id)
    assert r.status_code == 201
    s = r.json()
    assert (s["mode"], s["origin"], s["lesson_id"], s["total"]) == (
        "lesson_exercise",
        "self",
        lesson.id,
        4,
    )
    assert [q["position"] for q in s["questions"]] == [1, 2, 3, 4]
    q = s["questions"][0]
    assert "is_correct" not in q["options"][0] and q["result"] is None
    ids = {q["id"] for q in s["questions"]}
    assert all(db.get(Question, i).lesson_id == lesson.id for i in ids)


def test_practice_prefers_unseen_then_wrong_questions(client, db, auth, toeic, noun):
    s1 = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id, size=3).json()
    first = [q["id"] for q in s1["questions"]]
    assert all(db.get(Question, i).lesson_id is None for i in first)
    # Câu 1 sai, câu 2 đúng
    _, wrong = _options(db, first[0])
    right, _ = _options(db, first[1])
    for qid, opt in ((first[0], wrong), (first[1], right)):
        client.post(
            f"/practice/sessions/{s1['id']}/answers",
            json={"question_id": qid, "selected_option_id": opt.id, "time_spent_ms": 9000},
            headers=auth,
        )
    client.post(f"/practice/sessions/{s1['id']}/finish", json={}, headers=auth)

    total = len(
        db.scalars(
            select(Question.id).where(
                Question.skill_id == noun.id,
                Question.lesson_id.is_(None),
                Question.status == "active",
            )
        ).all()
    )
    s2 = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id, size=20).json()
    order = [q["id"] for q in s2["questions"]]
    assert len(order) == total
    # Câu chưa làm trước, rồi câu sai, câu đúng cuối cùng
    assert order[-2:] == [first[0], first[1]]
    assert first[2] not in order[-2:]


def test_answer_records_attempt_and_returns_feedback(client, db, auth, toeic, noun):
    s = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id).json()
    q = s["questions"][0]
    right, wrong = _options(db, q["id"])
    r = client.post(
        f"/practice/sessions/{s['id']}/answers",
        json={
            "question_id": q["id"],
            "selected_option_id": wrong.id,
            "time_spent_ms": 12000,
            "answer_changes": 2,
            "used_hint": True,
        },
        headers=auth,
    )
    assert r.status_code == 200
    res = r.json()
    assert res["is_correct"] is False and res["correct_option_id"] == right.id
    assert res["explanation"]
    assert all(o["rationale"] for o in res["options"])
    a = db.scalar(select(Attempt).where(Attempt.session_id == s["id"]))
    assert (a.skill_id, a.answer_changes, a.used_hint, a.is_rapid_guess) == (
        noun.id,
        2,
        True,
        False,
    )

    again = client.post(
        f"/practice/sessions/{s['id']}/answers",
        json={"question_id": q["id"], "selected_option_id": right.id, "time_spent_ms": 5000},
        headers=auth,
    )
    assert again.status_code == 409

    got = client.get(f"/practice/sessions/{s['id']}", headers=auth).json()
    assert got["answered"] == 1 and got["questions"][0]["result"]["is_correct"] is False


def test_fast_answer_is_rapid_guess_and_skip_is_wrong(client, db, auth, toeic, noun):
    s = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id).json()
    q1, q2 = s["questions"][0]["id"], s["questions"][1]["id"]
    right, _ = _options(db, q1)
    r = client.post(
        f"/practice/sessions/{s['id']}/answers",
        json={"question_id": q1, "selected_option_id": right.id, "time_spent_ms": 1200},
        headers=auth,
    ).json()
    assert r["is_rapid_guess"] is True and r["is_correct"] is True
    r = client.post(
        f"/practice/sessions/{s['id']}/answers",
        json={"question_id": q2, "selected_option_id": None, "time_spent_ms": 800},
        headers=auth,
    ).json()
    # Bỏ qua: sai, không phải đoán mò
    assert r["is_correct"] is False and r["is_rapid_guess"] is False


def test_answer_validation(client, db, auth, toeic, noun):
    s = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id, size=2).json()
    q = s["questions"][0]["id"]
    outside = db.scalar(
        select(Question.id).where(Question.id.notin_([x["id"] for x in s["questions"]]))
    )
    _, other_wrong = _options(db, outside)
    url = f"/practice/sessions/{s['id']}/answers"
    r = client.post(url, json={"question_id": outside, "time_spent_ms": 5000}, headers=auth)
    assert r.status_code == 422
    r = client.post(
        url,
        json={"question_id": q, "selected_option_id": other_wrong.id, "time_spent_ms": 5000},
        headers=auth,
    )
    assert r.status_code == 422


def test_events_and_finish_compute_summary(client, db, auth, toeic, noun):
    s = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id, size=3).json()
    q1 = s["questions"][0]["id"]
    r = client.post(
        f"/practice/sessions/{s['id']}/events",
        json={
            "events": [
                {"type": "focus_lost", "question_id": q1},
                {"type": "focus_back", "question_id": q1, "payload": {"away_ms": 40000}},
                {"type": "hint_open", "question_id": q1},
            ]
        },
        headers=auth,
    )
    assert r.status_code == 204
    right, _ = _options(db, q1)
    client.post(
        f"/practice/sessions/{s['id']}/answers",
        json={"question_id": q1, "selected_option_id": right.id, "time_spent_ms": 400_000},
        headers=auth,
    )
    r = client.post(f"/practice/sessions/{s['id']}/finish", json={}, headers=auth)
    assert r.status_code == 200
    summary = r.json()
    # Một câu tính tối đa 3 phút
    assert summary == {
        "id": s["id"],
        "end_reason": "submitted",
        "total": 3,
        "answered": 1,
        "correct": 1,
        "rapid_guesses": 0,
        "percent": 33,
        "active_sec": 180,
    }
    types = db.scalars(
        select(LearningEvent.type)
        .where(LearningEvent.session_id == s["id"])
        .order_by(LearningEvent.id)
    ).all()
    assert types == ["session_start", "focus_lost", "focus_back", "hint_open", "session_end"]

    closed = client.post(f"/practice/sessions/{s['id']}/finish", json={}, headers=auth)
    assert closed.status_code == 409
    late = client.post(
        f"/practice/sessions/{s['id']}/events",
        json={"events": [{"type": "idle_start"}]},
        headers=auth,
    )
    assert late.status_code == 409


def test_new_session_abandons_previous_open_one(client, db, auth, toeic, noun):
    s1 = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id).json()
    current = client.get(f"/practice/sessions/current?course_id={toeic.id}", headers=auth).json()
    assert current["id"] == s1["id"]
    s2 = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id).json()
    db.expire_all()
    assert db.get(PracticeSession, s1["id"]).end_reason == "abandoned"
    assert db.get(PracticeSession, s2["id"]).finished_at is None


def test_stale_session_times_out_at_last_activity(db, auth, toeic, noun):
    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    t0 = datetime(2026, 11, 1, 8, 0, tzinfo=UTC)
    s = service.start_session(
        db,
        user,
        StartSessionIn(course_id=toeic.id, mode="practice", skill_id=noun.id),
        now=t0,
    )
    right, _ = _options(db, s.questions[0].id)
    service.answer(
        db,
        user,
        s.id,
        AnswerIn(question_id=s.questions[0].id, selected_option_id=right.id, time_spent_ms=8000),
        now=t0 + timedelta(minutes=1),
    )
    assert service.close_stale_sessions(db, user.id, now=t0 + timedelta(minutes=30)) == 0
    assert service.close_stale_sessions(db, user.id, now=t0 + timedelta(hours=5)) == 1
    db.commit()
    row = db.get(PracticeSession, s.id)
    assert row.end_reason == "timeout"
    assert row.finished_at == t0 + timedelta(minutes=1)
    assert row.active_sec == 8


def test_other_users_session_is_hidden(client, db, auth, toeic, noun):
    s = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id).json()
    r = client.post(
        "/auth/login", data={"username": "giangvien@example.com", "password": "giangvien123"}
    )
    teacher = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get(f"/practice/sessions/{s['id']}", headers=teacher).status_code == 404


def test_invalid_start_requests(client, db, auth, toeic):
    sql = db.scalar(select(Course).where(Course.code == "sql"))
    sql_skill = db.scalar(select(Skill).where(Skill.course_id == sql.id))
    r = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=sql_skill.id)
    assert r.status_code == 422
    r = _start(client, auth, course_id=toeic.id, mode="lesson_exercise")
    assert r.status_code == 422
    r = _start(client, auth, course_id=toeic.id, mode="mock")
    assert r.status_code == 422


def test_expired_session_rejects_answer_events_and_finish_with_timeout(db, auth, toeic, noun):
    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    t0 = datetime(2026, 11, 1, 8, 0, tzinfo=UTC)

    # 1. Hết hạn khi gọi answer
    s1 = service.start_session(
        db,
        user,
        StartSessionIn(course_id=toeic.id, mode="practice", skill_id=noun.id, size=2),
        now=t0,
    )
    right1, _ = _options(db, s1.questions[0].id)
    service.answer(
        db,
        user,
        s1.id,
        AnswerIn(question_id=s1.questions[0].id, selected_option_id=right1.id, time_spent_ms=8000),
        now=t0 + timedelta(minutes=1),
    )
    right2, _ = _options(db, s1.questions[1].id)
    with pytest.raises(HTTPException) as exc:
        service.answer(
            db,
            user,
            s1.id,
            AnswerIn(
                question_id=s1.questions[1].id, selected_option_id=right2.id, time_spent_ms=9000
            ),
            now=t0 + timedelta(hours=5),
        )
    assert exc.value.status_code == 409
    row1 = db.get(PracticeSession, s1.id)
    assert row1.end_reason == "timeout"
    assert row1.finished_at == t0 + timedelta(minutes=1)
    assert row1.active_sec == 8

    # 2. Hết hạn khi gọi record_events và finish
    s2 = service.start_session(
        db,
        user,
        StartSessionIn(course_id=toeic.id, mode="practice", skill_id=noun.id, size=2),
        now=t0 + timedelta(hours=6),
    )
    with pytest.raises(HTTPException) as exc_ev:
        service.record_events(
            db,
            user,
            s2.id,
            [SessionEventIn(type="focus_lost")],
            now=t0 + timedelta(hours=10),
        )
    assert exc_ev.value.status_code == 409
    assert db.get(PracticeSession, s2.id).end_reason == "timeout"

    s3 = service.start_session(
        db,
        user,
        StartSessionIn(course_id=toeic.id, mode="practice", skill_id=noun.id, size=2),
        now=t0 + timedelta(hours=11),
    )
    with pytest.raises(HTTPException) as exc_fin:
        service.finish(db, user, s3.id, "submitted", now=t0 + timedelta(hours=15))
    assert exc_fin.value.status_code == 409
    assert db.get(PracticeSession, s3.id).end_reason == "timeout"


def test_rapid_guess_correct_is_still_prioritized_in_next_practice(client, db, auth, toeic, noun):
    s1 = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id, size=2).json()
    q_rapid, q_real = s1["questions"][0]["id"], s1["questions"][1]["id"]
    right_rapid, _ = _options(db, q_rapid)
    right_real, _ = _options(db, q_real)
    # Câu 1 đoán mò (< 3s) nhưng trúng; câu 2 làm thật đúng
    client.post(
        f"/practice/sessions/{s1['id']}/answers",
        json={"question_id": q_rapid, "selected_option_id": right_rapid.id, "time_spent_ms": 1000},
        headers=auth,
    )
    client.post(
        f"/practice/sessions/{s1['id']}/answers",
        json={"question_id": q_real, "selected_option_id": right_real.id, "time_spent_ms": 10000},
        headers=auth,
    )
    client.post(f"/practice/sessions/{s1['id']}/finish", json={}, headers=auth)

    s2 = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id, size=20).json()
    order = [q["id"] for q in s2["questions"]]
    # Câu làm thật đúng ở cuối; câu đoán mò trúng vẫn xếp ở nhóm chưa làm thật (không ở cuối)
    assert order[-1] == q_real
    assert order.index(q_rapid) < order.index(q_real)


def test_current_session_unknown_course_is_404(client, auth):
    assert client.get("/practice/sessions/current?course_id=99999", headers=auth).status_code == 404


def test_dropped_learner_cannot_continue_open_session(client, db, auth, toeic, noun):
    s = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id, size=2).json()
    q1 = s["questions"][0]["id"]
    right, _ = _options(db, q1)

    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    enrollment = db.scalar(
        select(Enrollment).where(Enrollment.user_id == user.id, Enrollment.course_id == toeic.id)
    )
    enrollment.status = "dropped"
    db.commit()

    r_ans = client.post(
        f"/practice/sessions/{s['id']}/answers",
        json={"question_id": q1, "selected_option_id": right.id, "time_spent_ms": 8000},
        headers=auth,
    )
    assert r_ans.status_code == 403
    r_ev = client.post(
        f"/practice/sessions/{s['id']}/events",
        json={"events": [{"type": "focus_lost"}]},
        headers=auth,
    )
    assert r_ev.status_code == 403
    r_fin = client.post(f"/practice/sessions/{s['id']}/finish", json={}, headers=auth)
    assert r_fin.status_code == 403


def test_lesson_exercise_ignores_extra_skill_id_in_event_payload(client, db, auth, toeic, noun):
    lesson = db.scalar(select(Lesson).where(Lesson.code == "pos_noun_01"))
    s = _start(
        client,
        auth,
        course_id=toeic.id,
        mode="lesson_exercise",
        lesson_id=lesson.id,
        skill_id=noun.id,
    ).json()
    ev = db.scalar(
        select(LearningEvent).where(
            LearningEvent.session_id == s["id"], LearningEvent.type == "session_start"
        )
    )
    assert "skill_id" not in ev.payload


def test_course_can_declare_its_own_rapid_guess_limit(client, db, auth, toeic, noun):
    toeic.config = {"ai": {"rapid_guess_ms": 8000}}
    db.commit()
    s = _start(client, auth, course_id=toeic.id, mode="practice", skill_id=noun.id).json()
    got = []
    for q, ms in zip(s["questions"], (7000, 9000), strict=False):
        right, _ = _options(db, q["id"])
        r = client.post(
            f"/practice/sessions/{s['id']}/answers",
            json={"question_id": q["id"], "selected_option_id": right.id, "time_spent_ms": ms},
            headers=auth,
        ).json()
        got.append(r["is_rapid_guess"])
    assert got == [True, False]
