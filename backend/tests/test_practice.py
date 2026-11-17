import json
import threading
from collections import defaultdict

from sqlalchemy import event, func, select
from sqlalchemy.engine import Engine

from app.models.activity import Attempt, PracticeSession
from app.models.content import Question, QuestionOption, Skill, Subject
from app.models.user import User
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


def _count_active(db, skill_id: int) -> int:
    return db.scalar(
        select(func.count())
        .select_from(Question)
        .where(Question.skill_id == skill_id, Question.is_active.is_(True))
    )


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
    assert client.get("/practice/sessions").status_code == 401
    assert client.get("/practice/sessions/1").status_code == 401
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

    # Xin nhiều hơn số câu của pos_noun: trả đúng toàn bộ câu đang có, không lỗi
    with TestSession() as db:
        noun_bank = _count_active(db, noun_id)
    r1 = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id, noun_id], "size": noun_bank + 5},
        headers=headers,
    )
    assert r1.status_code == 201
    qs1 = r1.json()["questions"]
    assert len(qs1) == noun_bank
    assert all(q["skill_id"] == noun_id for q in qs1)
    assert all(q["passage"] is None for q in qs1)

    # Part 6 questions must include shared passage object {id, content}
    r2 = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [p6_id], "size": 6},
        headers=headers,
    )
    assert r2.status_code == 201
    qs2 = r2.json()["questions"]
    # Đoạn văn không bị tách, nên có thể ít hơn 6 câu (vd đoạn 4 câu + không vừa đoạn nào nữa)
    assert 3 <= len(qs2) <= 6
    assert all(
        isinstance(q["passage"], dict)
        and set(q["passage"]) == {"id", "content"}
        and bool(q["passage"]["content"])
        for q in qs2
    )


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
        noun_bank = _count_active(db, noun_id)
        adv_bank = _count_active(db, adv_id)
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

    # Phát toàn bộ câu của hai kỹ năng để chắc chắn ba câu trên nằm trong phiên
    size = noun_bank + adv_bank
    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id, adv_id], "size": size},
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
    # Mọi câu của noun + adverb đã phát: 2 trả lời, 1 bỏ qua, còn lại chưa làm
    assert summary["total"] == size
    assert summary["answered"] == 2
    assert summary["skipped"] == 1
    assert summary["unanswered"] == size - 3
    assert summary["correct"] == 1
    assert summary["score"] == round(100 / size, 2)
    assert summary["accuracy"] == 0.5

    by_skill = {item["skill_code"]: item for item in summary["by_skill"]}
    assert set(by_skill) == {"pos_noun", "pos_adverb"}
    noun = by_skill["pos_noun"]
    assert (noun["total"], noun["answered"], noun["skipped"], noun["unanswered"]) == (
        noun_bank,
        2,
        0,
        noun_bank - 2,
    )
    assert noun["correct"] == 1
    assert noun["score"] == round(100 / noun_bank, 2)
    assert noun["accuracy"] == 0.5
    assert noun["avg_time_spent_ms"] == 1800.0

    adv = by_skill["pos_adverb"]
    assert (adv["total"], adv["answered"], adv["skipped"], adv["unanswered"]) == (
        adv_bank,
        0,
        1,
        adv_bank - 1,
    )
    assert adv["correct"] == 0
    assert adv["score"] == 0.0
    assert adv["accuracy"] == 0.0
    assert adv["avg_time_spent_ms"] == 900.0

    with TestSession() as db:
        sess = db.get(PracticeSession, session_id)
        assert (sess.total, sess.correct) == (size, 1)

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


def test_start_session_part6_cluster_sampling_and_too_small_size(client):
    """Part 6 clusters are never split, stay contiguous by code, and size=2 fails cleanly."""
    subject_id, _, skill_map = _seed_toeic()
    p6_id = skill_map["p6_text_completion"]
    noun_id = skill_map["pos_noun"]
    headers = _register_and_login(client)

    # 1. size=3 on p6_text_completion returns 1 contiguous cluster of 3 sorted by code
    r3 = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [p6_id], "size": 3},
        headers=headers,
    )
    assert r3.status_code == 201
    existing_session_id = r3.json()["session"]["id"]
    qs3 = r3.json()["questions"]
    assert len(qs3) == 3
    passage_ids = {q["passage"]["id"] for q in qs3}
    assert len(passage_ids) == 1
    assert [q["code"] for q in qs3] == sorted(q["code"] for q in qs3)

    # 2. size=2 on only p6_text_completion fails 400 without creating or closing existing session
    r2 = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [p6_id], "size": 2},
        headers=headers,
    )
    assert r2.status_code == 400
    assert r2.json()["detail"]
    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(PracticeSession)) == 1
        existing = db.get(PracticeSession, existing_session_id)
        assert existing.finished_at is None

    with TestSession() as db:
        cluster_size = dict(
            db.execute(
                select(Question.passage_id, func.count())
                .where(Question.passage_id.is_not(None), Question.is_active.is_(True))
                .group_by(Question.passage_id)
            ).all()
        )

    # 3. Mixed sampling (size=10 across p6 + standalone) never splits any Part 6 cluster
    for _ in range(10):
        r_mix = client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "skill_ids": [p6_id, noun_id], "size": 10},
            headers=headers,
        )
        assert r_mix.status_code == 201
        qs = r_mix.json()["questions"]
        assert len(qs) <= 10

        positions_by_passage: dict[int, list[tuple[int, str]]] = defaultdict(list)
        for idx, q in enumerate(qs):
            if q["passage"] is not None:
                positions_by_passage[q["passage"]["id"]].append((idx, q["code"]))

        for passage_id, entries in positions_by_passage.items():
            indices = [pos for pos, _ in entries]
            codes = [code for _, code in entries]
            assert len(entries) == cluster_size[passage_id]
            assert indices == list(range(indices[0], indices[0] + len(indices)))
            assert codes == sorted(codes)


def test_start_session_closes_previous_open_session_same_subject_only(client):
    """Starting a 2nd session on the same subject closes the 1st; another subject stays open."""
    subject_id, _, skill_map = _seed_toeic()
    other_subject_id, _, _, _ = _create_second_subject_with_question()
    noun_id = skill_map["pos_noun"]
    adv_id = skill_map["pos_adverb"]
    headers = _register_and_login(client)

    # Start TOEIC session 1 (5 questions) and answer 2 (1 correct, 1 wrong)
    r1 = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 5},
        headers=headers,
    )
    assert r1.status_code == 201
    s1_id = r1.json()["session"]["id"]
    q1, q2 = r1.json()["questions"][0], r1.json()["questions"][1]

    with TestSession() as db:
        q1_correct_id = next(o.id for o in db.get(Question, q1["id"]).options if o.is_correct)
        q2_wrong_id = next(o.id for o in db.get(Question, q2["id"]).options if not o.is_correct)

    assert (
        client.post(
            f"/practice/sessions/{s1_id}/answers",
            json={"question_id": q1["id"], "option_id": q1_correct_id, "time_spent_ms": 1000},
            headers=headers,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/practice/sessions/{s1_id}/answers",
            json={"question_id": q2["id"], "option_id": q2_wrong_id, "time_spent_ms": 1200},
            headers=headers,
        ).status_code
        == 200
    )

    # Start session on another subject: TOEIC session 1 remains open
    r_other = client.post(
        "/practice/sessions",
        json={"subject_id": other_subject_id, "size": 1},
        headers=headers,
    )
    assert r_other.status_code == 201
    other_sess_id = r_other.json()["session"]["id"]

    with TestSession() as db:
        assert db.get(PracticeSession, s1_id).finished_at is None
        assert db.get(PracticeSession, other_sess_id).finished_at is None

    # Start TOEIC session 2: TOEIC session 1 is finalized; other subject stays open
    r2 = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [adv_id], "size": 5},
        headers=headers,
    )
    assert r2.status_code == 201
    s2_id = r2.json()["session"]["id"]

    with TestSession() as db:
        s1 = db.get(PracticeSession, s1_id)
        s2 = db.get(PracticeSession, s2_id)
        other_s = db.get(PracticeSession, other_sess_id)
        assert s1.finished_at is not None
        assert (s1.total, s1.correct) == (5, 1)
        assert s2.finished_at is None
        assert other_s.finished_at is None

    # Calling finish on auto-closed session is idempotent and returns computed breakdown
    r_fin = client.post(f"/practice/sessions/{s1_id}/finish", headers=headers)
    assert r_fin.status_code == 200
    fin = r_fin.json()
    assert (fin["total"], fin["answered"], fin["correct"], fin["unanswered"]) == (5, 2, 1, 3)


def test_concurrent_create_session_collision_returns_409(client):
    """Concurrent open-session insert hitting uq_practice_sessions_open returns HTTP 409."""
    subject_id, _, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    headers = _register_and_login(client)

    with TestSession() as db:
        user_id = db.scalar(select(User.id))

    tx1_flushed = threading.Event()
    main_inserting = threading.Event()
    worker_errors: list[BaseException] = []

    def hold_open_session():
        try:
            with TestSession() as tx1:
                tx1.add(PracticeSession(user_id=user_id, subject_id=subject_id, total=1))
                tx1.flush()
                tx1_flushed.set()
                assert main_inserting.wait(timeout=5)
                tx1.commit()
        except BaseException as exc:  # pragma: no cover - surfaced by assertion below
            worker_errors.append(exc)

    def on_before_cursor_execute(conn, cursor, statement, parameters, context, executemany):
        if "INSERT INTO practice_sessions" in statement:
            main_inserting.set()

    worker = threading.Thread(target=hold_open_session)
    worker.start()
    assert tx1_flushed.wait(timeout=5)

    event.listen(Engine, "before_cursor_execute", on_before_cursor_execute)
    try:
        r = client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 1},
            headers=headers,
        )
    finally:
        event.remove(Engine, "before_cursor_execute", on_before_cursor_execute)
        main_inserting.set()
        worker.join(timeout=5)

    assert not worker_errors
    assert r.status_code == 409
    with TestSession() as db:
        open_count = db.scalar(
            select(func.count())
            .select_from(PracticeSession)
            .where(
                PracticeSession.user_id == user_id,
                PracticeSession.subject_id == subject_id,
                PracticeSession.finished_at.is_(None),
            )
        )
        assert open_count == 1


def test_get_session_detail_open_finished_and_ownership(client):
    """GET /practice/sessions/{id} enforces ownership, hides open answers, reveals when finished."""
    subject_id, _, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    headers_a = _register_and_login(client, email="owner@test.com")
    headers_b = _register_and_login(client, email="other@test.com")

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 5},
        headers=headers_a,
    )
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]
    start_questions = r_start.json()["questions"]

    # Ownership & missing session -> 404
    assert client.get(f"/practice/sessions/{session_id}", headers=headers_b).status_code == 404
    assert client.get("/practice/sessions/999999", headers=headers_a).status_code == 404

    # Answer 2 questions (1 choice, 1 skipped)
    q1, q2 = start_questions[0], start_questions[1]
    with TestSession() as db:
        q1_correct_id = next(o.id for o in db.get(Question, q1["id"]).options if o.is_correct)

    ans1 = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": q1["id"], "option_id": q1_correct_id, "time_spent_ms": 1100},
        headers=headers_a,
    ).json()
    ans2 = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": q2["id"], "option_id": None, "time_spent_ms": 700},
        headers=headers_a,
    ).json()

    # Open session GET: matches answers, ordered questions, zero leakage for unanswered
    r_open = client.get(f"/practice/sessions/{session_id}", headers=headers_a)
    assert r_open.status_code == 200
    detail_open = r_open.json()
    assert detail_open["session"]["id"] == session_id
    assert detail_open["session"]["finished_at"] is None
    assert [q["id"] for q in detail_open["questions"]] == [q["id"] for q in start_questions]
    assert detail_open["answers"] == [ans1, ans2]
    assert detail_open["result"] is None
    assert detail_open["unanswered_feedbacks"] == []

    open_raw = json.dumps(
        {
            "questions": detail_open["questions"],
            "unanswered_feedbacks": detail_open["unanswered_feedbacks"],
        }
    )
    for forbidden in ("is_correct", "rationale", "explanation", "correct_option_id"):
        assert forbidden not in open_raw

    # Finish session, then GET returns result and unanswered_feedbacks in position order
    finish_resp = client.post(f"/practice/sessions/{session_id}/finish", headers=headers_a).json()
    r_fin = client.get(f"/practice/sessions/{session_id}", headers=headers_a)
    assert r_fin.status_code == 200
    detail_fin = r_fin.json()
    assert detail_fin["session"]["finished_at"] is not None
    assert detail_fin["answers"] == [ans1, ans2]
    assert detail_fin["result"] == finish_resp

    expected_unanswered_qids = [q["id"] for q in start_questions[2:]]
    unanswered_qids = [fb["question_id"] for fb in detail_fin["unanswered_feedbacks"]]
    assert unanswered_qids == expected_unanswered_qids
    for fb in detail_fin["unanswered_feedbacks"]:
        assert fb["correct_option_id"]
        assert fb["correct_option_label"] in ("A", "B", "C", "D")
        assert fb["explanation"]
        assert len(fb["options"]) == 4


def test_get_session_legacy_attempt_with_null_mastery(client):
    """GET /practice/sessions/{id} handles legacy Attempt rows with NULL mastery columns."""
    subject_id, _, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    headers = _register_and_login(client)

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 2},
        headers=headers,
    )
    session_id = r_start.json()["session"]["id"]
    q1 = r_start.json()["questions"][0]

    with TestSession() as db:
        user_id = db.scalar(select(User.id))
        q1_orm = db.get(Question, q1["id"])
        correct_opt = next(o for o in q1_orm.options if o.is_correct)
        db.add(
            Attempt(
                session_id=session_id,
                user_id=user_id,
                question_id=q1_orm.id,
                skill_id=q1_orm.skill_id,
                selected_option_id=correct_opt.id,
                is_correct=True,
                time_spent_ms=1500,
                p_mastery_before=None,
                p_mastery_after=None,
                predicted_correct=None,
            )
        )
        db.commit()

    r = client.get(f"/practice/sessions/{session_id}", headers=headers)
    assert r.status_code == 200
    answers = r.json()["answers"]
    assert len(answers) == 1
    assert answers[0]["mastery_before"] is None
    assert answers[0]["mastery_after"] is None


def test_list_sessions_filters_ordering_counts_and_single_query(client):
    """GET /practice/sessions filters, orders newest first, counts submitted in 1 query."""
    toeic_id, _, skill_map = _seed_toeic()
    math_id, _, _, _ = _create_second_subject_with_question()
    noun_id = skill_map["pos_noun"]
    adv_id = skill_map["pos_adverb"]

    headers_a = _register_and_login(client, email="user_a@test.com")
    headers_b = _register_and_login(client, email="user_b@test.com")

    # Session 1 (TOEIC, 2 attempts, auto-closed by session 2)
    s1 = client.post(
        "/practice/sessions",
        json={"subject_id": toeic_id, "skill_ids": [noun_id], "size": 3},
        headers=headers_a,
    ).json()
    s1_id = s1["session"]["id"]
    for q in s1["questions"][:2]:
        assert (
            client.post(
                f"/practice/sessions/{s1_id}/answers",
                json={"question_id": q["id"], "option_id": None, "time_spent_ms": 500},
                headers=headers_a,
            ).status_code
            == 200
        )

    # Session 2 (TOEIC, 1 attempt, finished explicitly)
    s2 = client.post(
        "/practice/sessions",
        json={"subject_id": toeic_id, "skill_ids": [adv_id], "size": 3},
        headers=headers_a,
    ).json()
    s2_id = s2["session"]["id"]
    assert (
        client.post(
            f"/practice/sessions/{s2_id}/answers",
            json={
                "question_id": s2["questions"][0]["id"],
                "option_id": s2["questions"][0]["options"][0]["id"],
                "time_spent_ms": 800,
            },
            headers=headers_a,
        ).status_code
        == 200
    )
    assert client.post(f"/practice/sessions/{s2_id}/finish", headers=headers_a).status_code == 200

    # Session 3 (TOEIC, 3 attempts, active)
    s3 = client.post(
        "/practice/sessions",
        json={"subject_id": toeic_id, "skill_ids": [noun_id], "size": 3},
        headers=headers_a,
    ).json()
    s3_id = s3["session"]["id"]
    for q in s3["questions"]:
        assert (
            client.post(
                f"/practice/sessions/{s3_id}/answers",
                json={"question_id": q["id"], "option_id": None, "time_spent_ms": 400},
                headers=headers_a,
            ).status_code
            == 200
        )

    # Session 4 (Math, 0 attempts, active)
    s4 = client.post(
        "/practice/sessions",
        json={"subject_id": math_id, "size": 1},
        headers=headers_a,
    ).json()
    s4_id = s4["session"]["id"]

    # User B creates a session that must never appear for User A
    sb = client.post(
        "/practice/sessions",
        json={"subject_id": toeic_id, "skill_ids": [noun_id], "size": 2},
        headers=headers_b,
    ).json()
    sb_id = sb["session"]["id"]

    # Verify single-query execution (no N+1) using SQLAlchemy event listener
    executed_sql: list[str] = []

    def record_sql(conn, cursor, statement, parameters, context, executemany):
        executed_sql.append(statement)

    event.listen(Engine, "before_cursor_execute", record_sql)
    try:
        r_all = client.get("/practice/sessions", headers=headers_a)
    finally:
        event.remove(Engine, "before_cursor_execute", record_sql)

    assert r_all.status_code == 200
    all_items = r_all.json()
    assert [(item["id"], item["submitted"]) for item in all_items] == [
        (s4_id, 0),
        (s3_id, 3),
        (s2_id, 1),
        (s1_id, 2),
    ]
    assert all("answered" not in item for item in all_items)
    assert sb_id not in {item["id"] for item in all_items}

    practice_queries = [
        sql for sql in executed_sql if "practice_sessions" in sql or "attempts" in sql
    ]
    assert len(practice_queries) == 1

    # Filters: status & subject_id & limit
    r_active = client.get("/practice/sessions", params={"status": "active"}, headers=headers_a)
    assert [item["id"] for item in r_active.json()] == [s4_id, s3_id]

    r_finished = client.get("/practice/sessions", params={"status": "finished"}, headers=headers_a)
    assert [item["id"] for item in r_finished.json()] == [s2_id, s1_id]

    r_toeic = client.get("/practice/sessions", params={"subject_id": toeic_id}, headers=headers_a)
    assert [item["id"] for item in r_toeic.json()] == [s3_id, s2_id, s1_id]

    r_toeic_active = client.get(
        "/practice/sessions",
        params={"subject_id": toeic_id, "status": "active"},
        headers=headers_a,
    )
    assert [item["id"] for item in r_toeic_active.json()] == [s3_id]

    r_limit = client.get("/practice/sessions", params={"limit": 2}, headers=headers_a)
    assert [item["id"] for item in r_limit.json()] == [s4_id, s3_id]

    # Validation: limit bounds & invalid status -> 422
    assert (
        client.get("/practice/sessions", params={"limit": 0}, headers=headers_a).status_code == 422
    )
    assert (
        client.get("/practice/sessions", params={"limit": 101}, headers=headers_a).status_code
        == 422
    )
    assert (
        client.get("/practice/sessions", params={"status": "paused"}, headers=headers_a).status_code
        == 422
    )


def test_create_session_only_loads_options_for_picked_questions(client):
    """create_session selects light rows first and loads options only for picked questions."""
    subject_id, _, _ = _seed_toeic()
    headers = _register_and_login(client)

    options_rows = 0

    def count_option_rows(conn, cursor, statement, parameters, context, executemany):
        nonlocal options_rows
        if statement.lstrip().upper().startswith("SELECT") and "question_options" in statement:
            options_rows += cursor.rowcount

    event.listen(Engine, "after_cursor_execute", count_option_rows)
    try:
        r = client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "size": 3},
            headers=headers,
        )
    finally:
        event.remove(Engine, "after_cursor_execute", count_option_rows)

    assert r.status_code == 201
    assert len(r.json()["questions"]) == 3
    assert options_rows == 12
