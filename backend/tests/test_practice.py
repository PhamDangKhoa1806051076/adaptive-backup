import json

from sqlalchemy import func, select

from app.models.activity import Attempt, PracticeSession
from app.models.content import Question, QuestionOption, Skill, Subject
from scripts.seed_toeic import seed
from tests.conftest import TestSession


def _register_and_login(
    client,
    email="learner@test.com",
    password="matkhau123",
    full_name="Hoc Vien",
):
    r = client.post(
        "/auth/register",
        json={"email": email, "password": password, "full_name": full_name},
    )
    assert r.status_code == 201
    tok = client.post("/auth/login", data={"username": email, "password": password})
    assert tok.status_code == 200
    return {"Authorization": f"Bearer {tok.json()['access_token']}"}


def _seed_toeic():
    with TestSession() as db:
        seed(db)
        db.commit()
        toeic = db.scalar(select(Subject).where(Subject.code == "toeic"))
        skills = list(
            db.scalars(select(Skill).where(Skill.subject_id == toeic.id).order_by(Skill.id))
        )
        return toeic.id, [s.id for s in skills], {s.code: s.id for s in skills}


def _create_second_subject_with_question():
    with TestSession() as db:
        subj = Subject(code="math", name="Toán", description="Toán cơ bản")
        db.add(subj)
        db.flush()
        skill = Skill(subject_id=subj.id, code="algebra", name="Đại số")
        db.add(skill)
        db.flush()
        q = Question(
            code="math_001",
            skill_id=skill.id,
            content="1 + 1 = ?",
            difficulty=1,
            explanation="1 + 1 = 2.",
        )
        q.options = [
            QuestionOption(label="A", content="1", is_correct=False, rationale="Sai"),
            QuestionOption(label="B", content="2", is_correct=True, rationale="Đúng"),
            QuestionOption(label="C", content="3", is_correct=False, rationale="Sai"),
            QuestionOption(label="D", content="4", is_correct=False, rationale="Sai"),
        ]
        db.add(q)
        db.commit()
        return subj.id, skill.id, q.id, q.options[0].id


def test_practice_endpoints_require_auth(client):
    assert client.post("/practice/sessions", json={"subject_id": 1}).status_code == 401
    assert (
        client.post(
            "/practice/sessions/1/answers",
            json={"question_id": 1, "option_id": 1, "time_spent_ms": 1000},
        ).status_code
        == 401
    )
    assert client.post("/practice/sessions/1/finish").status_code == 401


def test_start_session_default_size_and_no_answer_leakage(client):
    subject_id, _, _ = _seed_toeic()
    headers = _register_and_login(client)

    r = client.post("/practice/sessions", json={"subject_id": subject_id}, headers=headers)
    assert r.status_code == 201
    payload = r.json()

    session = payload["session"]
    assert session["subject_id"] == subject_id
    assert session["mode"] == "practice"
    assert session["total"] == 10  # số câu đã phát
    assert session["correct"] == 0
    assert session["finished_at"] is None

    questions = payload["questions"]
    assert len(questions) == 10
    assert len({q["id"] for q in questions}) == 10

    raw = json.dumps(questions)
    for forbidden in ("is_correct", "rationale", "explanation", "correct_option_id"):
        assert forbidden not in raw

    for q in questions:
        assert [opt["label"] for opt in q["options"]] == ["A", "B", "C", "D"]
        assert q["skill_id"]
        assert q["skill_code"]
        assert q["skill_name"]


def test_start_session_filters_by_skill_ids_and_caps_by_available(client):
    subject_id, _, skill_map = _seed_toeic()
    headers = _register_and_login(client)

    noun_id = skill_map["pos_noun"]
    p6_id = skill_map["p6_text_completion"]

    # pos_noun has 5 questions; requesting size=10 should return all 5 cleanly
    r1 = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id, noun_id], "size": 10},
        headers=headers,
    )
    assert r1.status_code == 201
    qs1 = r1.json()["questions"]
    assert len(qs1) == 5
    assert all(q["skill_id"] == noun_id for q in qs1)

    # Part 6 questions must include shared passage text
    r2 = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [p6_id], "size": 6},
        headers=headers,
    )
    assert r2.status_code == 201
    qs2 = r2.json()["questions"]
    assert len(qs2) == 6
    assert all(q["passage"] for q in qs2)


def test_start_session_excludes_inactive_questions_and_validates_inputs(client):
    subject_id, _, skill_map = _seed_toeic()
    other_subject_id, other_skill_id, _, _ = _create_second_subject_with_question()
    noun_id = skill_map["pos_noun"]

    # Deactivate all questions in pos_noun
    with TestSession() as db:
        for q in db.scalars(select(Question).where(Question.skill_id == noun_id)):
            q.is_active = False
        db.commit()

    headers = _register_and_login(client)

    # Subject not found -> 404
    assert (
        client.post("/practice/sessions", json={"subject_id": 999999}, headers=headers).status_code
        == 404
    )

    # Skill from another subject -> 400
    assert (
        client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "skill_ids": [other_skill_id]},
            headers=headers,
        ).status_code
        == 400
    )

    # Skill with zero active questions -> 400, no session created
    assert (
        client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "skill_ids": [noun_id]},
            headers=headers,
        ).status_code
        == 400
    )
    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(PracticeSession)) == 0

    # Invalid size -> 422
    assert (
        client.post(
            "/practice/sessions",
            json={"subject_id": other_subject_id, "size": 0},
            headers=headers,
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/practice/sessions",
            json={"subject_id": other_subject_id, "size": 101},
            headers=headers,
        ).status_code
        == 422
    )
    # Too many skill filters -> 422
    assert (
        client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "skill_ids": list(range(1, 52))},
            headers=headers,
        ).status_code
        == 422
    )


def test_submit_answers_and_finish_session_full_flow(client):
    subject_id, _, skill_map = _seed_toeic()
    headers = _register_and_login(client)

    noun_id = skill_map["pos_noun"]
    adv_id = skill_map["pos_adverb"]

    # Load 2 questions from noun and 1 from adverb so we can verify per-skill breakdown
    with TestSession() as db:
        noun_qs = list(
            db.scalars(
                select(Question).where(Question.skill_id == noun_id).order_by(Question.id).limit(2)
            )
        )
        adv_q = db.scalars(
            select(Question).where(Question.skill_id == adv_id).order_by(Question.id).limit(1)
        ).first()

        q1_id = noun_qs[0].id
        q1_correct_opt = next(o for o in noun_qs[0].options if o.is_correct)
        q1_explanation = noun_qs[0].explanation

        q2_id = noun_qs[1].id
        q2_wrong_opt = next(o for o in noun_qs[1].options if not o.is_correct)
        q2_correct_opt = next(o for o in noun_qs[1].options if o.is_correct)
        q2_explanation = noun_qs[1].explanation

        q3_id = adv_q.id
        q3_correct_opt = next(o for o in adv_q.options if o.is_correct)

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id, adv_id], "size": 10},
        headers=headers,
    )
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]

    # 1. Correct answer
    r_ans1 = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": q1_id, "option_id": q1_correct_opt.id, "time_spent_ms": 1200},
        headers=headers,
    )
    assert r_ans1.status_code == 200
    ans1 = r_ans1.json()
    assert ans1["is_correct"] is True
    assert ans1["selected_option_id"] == q1_correct_opt.id
    assert ans1["correct_option_id"] == q1_correct_opt.id
    assert ans1["correct_option_label"] == q1_correct_opt.label
    assert ans1["explanation"] == q1_explanation
    assert ans1["selected_option_rationale"] == q1_correct_opt.rationale
    assert len(ans1["options"]) == 4
    assert ans1["mastery_before"] < ans1["mastery_after"]

    # 2. Wrong answer
    r_ans2 = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": q2_id, "option_id": q2_wrong_opt.id, "time_spent_ms": 2400},
        headers=headers,
    )
    assert r_ans2.status_code == 200
    ans2 = r_ans2.json()
    assert ans2["is_correct"] is False
    assert ans2["selected_option_id"] == q2_wrong_opt.id
    assert ans2["correct_option_id"] == q2_correct_opt.id
    assert ans2["correct_option_label"] == q2_correct_opt.label
    assert ans2["explanation"] == q2_explanation
    assert ans2["selected_option_rationale"] == q2_wrong_opt.rationale
    assert ans2["mastery_before"] == ans1["mastery_after"]
    assert ans2["mastery_after"] < ans2["mastery_before"]

    # 3. Skipped question (option_id=None)
    r_ans3 = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": q3_id, "option_id": None, "time_spent_ms": 900},
        headers=headers,
    )
    assert r_ans3.status_code == 200
    ans3 = r_ans3.json()
    assert ans3["is_correct"] is False
    assert ans3["selected_option_id"] is None
    assert ans3["selected_option_rationale"] is None
    assert ans3["correct_option_id"] == q3_correct_opt.id
    assert ans3["mastery_after"] < ans3["mastery_before"]

    # Finish session
    r_finish = client.post(f"/practice/sessions/{session_id}/finish", headers=headers)
    assert r_finish.status_code == 200
    summary = r_finish.json()
    assert summary["session_id"] == session_id
    assert summary["subject_id"] == subject_id
    assert summary["finished_at"] is not None
    # 10 câu đã phát (5 noun + 5 adverb): 2 trả lời, 1 bỏ qua, 7 chưa làm
    assert summary["total"] == 10
    assert summary["answered"] == 2
    assert summary["skipped"] == 1
    assert summary["unanswered"] == 7
    assert summary["correct"] == 1
    assert summary["score"] == 10.0
    assert summary["accuracy"] == 0.5

    by_skill = {item["skill_code"]: item for item in summary["by_skill"]}
    assert set(by_skill) == {"pos_noun", "pos_adverb"}
    noun = by_skill["pos_noun"]
    assert (noun["total"], noun["answered"], noun["skipped"], noun["unanswered"]) == (5, 2, 0, 3)
    assert noun["correct"] == 1
    assert noun["score"] == 20.0
    assert noun["accuracy"] == 0.5
    assert noun["avg_time_spent_ms"] == 1800.0

    adv = by_skill["pos_adverb"]
    assert (adv["total"], adv["answered"], adv["skipped"], adv["unanswered"]) == (5, 0, 1, 4)
    assert adv["correct"] == 0
    assert adv["score"] == 0.0
    assert adv["accuracy"] == 0.0
    assert adv["avg_time_spent_ms"] == 900.0

    with TestSession() as db:
        sess = db.get(PracticeSession, session_id)
        assert (sess.total, sess.correct) == (10, 1)

    # Re-finishing is idempotent
    r_finish_again = client.post(f"/practice/sessions/{session_id}/finish", headers=headers)
    assert r_finish_again.status_code == 200
    assert r_finish_again.json() == summary

    # Cannot submit answer after session finished
    with TestSession() as db:
        extra_q = db.scalars(
            select(Question).where(Question.skill_id == adv_id, Question.id != q3_id)
        ).first()
        extra_q_id = extra_q.id
        extra_opt_id = extra_q.options[0].id

    r_after = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": extra_q_id, "option_id": extra_opt_id, "time_spent_ms": 500},
        headers=headers,
    )
    assert r_after.status_code == 409


def test_submit_answer_validations_and_ownership(client):
    subject_id, _, skill_map = _seed_toeic()
    _, _, other_q_id, other_opt_id = _create_second_subject_with_question()

    headers_a = _register_and_login(client, email="a@test.com")
    headers_b = _register_and_login(client, email="b@test.com")

    r_start = client.post("/practice/sessions", json={"subject_id": subject_id}, headers=headers_a)
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]
    q1 = r_start.json()["questions"][0]
    q2 = r_start.json()["questions"][1]

    # User B cannot see User A's session: reported as not found
    assert (
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={
                "question_id": q1["id"],
                "option_id": q1["options"][0]["id"],
                "time_spent_ms": 1000,
            },
            headers=headers_b,
        ).status_code
        == 404
    )
    assert (
        client.post(f"/practice/sessions/{session_id}/finish", headers=headers_b).status_code == 404
    )

    # Non-existent session -> 404
    assert (
        client.post(
            "/practice/sessions/999999/answers",
            json={
                "question_id": q1["id"],
                "option_id": q1["options"][0]["id"],
                "time_spent_ms": 1000,
            },
            headers=headers_a,
        ).status_code
        == 404
    )
    assert client.post("/practice/sessions/999999/finish", headers=headers_a).status_code == 404

    # time_spent_ms out of range (negative or over 1 hour) -> 422
    for bad_time in (-1, 60 * 60 * 1000 + 1):
        assert (
            client.post(
                f"/practice/sessions/{session_id}/answers",
                json={
                    "question_id": q1["id"],
                    "option_id": q1["options"][0]["id"],
                    "time_spent_ms": bad_time,
                },
                headers=headers_a,
            ).status_code
            == 422
        )

    # Option belonging to another question -> 400
    assert (
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={
                "question_id": q1["id"],
                "option_id": q2["options"][0]["id"],
                "time_spent_ms": 1000,
            },
            headers=headers_a,
        ).status_code
        == 400
    )

    # Question from another subject -> 400
    assert (
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={
                "question_id": other_q_id,
                "option_id": other_opt_id,
                "time_spent_ms": 1000,
            },
            headers=headers_a,
        ).status_code
        == 400
    )

    # Non-existent question -> 400 (not part of this session)
    assert (
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={"question_id": 999999, "option_id": None, "time_spent_ms": 1000},
            headers=headers_a,
        ).status_code
        == 400
    )

    # Active question of the same subject that was not served in this session -> 400
    served_ids = {q["id"] for q in r_start.json()["questions"]}
    with TestSession() as db:
        not_served = db.scalars(
            select(Question)
            .join(Skill)
            .where(Skill.subject_id == subject_id, Question.id.not_in(served_ids))
        ).first()
        not_served_id, not_served_opt = not_served.id, not_served.options[0].id
    assert (
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={
                "question_id": not_served_id,
                "option_id": not_served_opt,
                "time_spent_ms": 1000,
            },
            headers=headers_a,
        ).status_code
        == 400
    )

    # A served question deactivated mid-session can still be answered
    with TestSession() as db:
        q2_orm = db.get(Question, q2["id"])
        q2_orm.is_active = False
        db.commit()

    assert (
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={
                "question_id": q2["id"],
                "option_id": q2["options"][0]["id"],
                "time_spent_ms": 1000,
            },
            headers=headers_a,
        ).status_code
        == 200
    )

    # Duplicate answer -> 409 and does not double-count
    assert (
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={
                "question_id": q1["id"],
                "option_id": q1["options"][0]["id"],
                "time_spent_ms": 1000,
            },
            headers=headers_a,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={
                "question_id": q1["id"],
                "option_id": q1["options"][1]["id"],
                "time_spent_ms": 1000,
            },
            headers=headers_a,
        ).status_code
        == 409
    )

    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(Attempt)) == 2
        sess = db.get(PracticeSession, session_id)
        assert sess.total == 10


def test_finish_empty_session(client):
    subject_id, _, _ = _seed_toeic()
    headers = _register_and_login(client)

    r_start = client.post("/practice/sessions", json={"subject_id": subject_id}, headers=headers)
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]

    r_finish = client.post(f"/practice/sessions/{session_id}/finish", headers=headers)
    assert r_finish.status_code == 200
    summary = r_finish.json()
    assert summary["total"] == 10
    assert summary["unanswered"] == 10
    assert summary["answered"] == summary["skipped"] == summary["correct"] == 0
    assert summary["score"] == 0.0
    assert summary["accuracy"] == 0.0
    assert sum(item["total"] for item in summary["by_skill"]) == 10
    assert all(item["unanswered"] == item["total"] for item in summary["by_skill"])
    assert summary["finished_at"] is not None
