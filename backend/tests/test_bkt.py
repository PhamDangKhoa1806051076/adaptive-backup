import json

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.models.activity import Attempt, PracticeSession
from app.models.content import Question, QuestionOption, Skill, Subject
from app.models.mastery import SkillMastery
from app.models.user import User
from app.modules.bkt import engine
from app.modules.practice import service as practice_service
from app.modules.practice.schemas import SubmitAnswerIn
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
        return toeic.id, {s.code: s.id for s in skills}


def _get_question_options_map(skill_id: int) -> dict[int, tuple[int, int]]:
    """Return {question_id: (correct_option_id, wrong_option_id)} for a skill."""
    with TestSession() as db:
        questions = list(
            db.scalars(select(Question).where(Question.skill_id == skill_id).order_by(Question.id))
        )
        result: dict[int, tuple[int, int]] = {}
        for q in questions:
            correct_opt = next(o.id for o in q.options if o.is_correct)
            wrong_opt = next(o.id for o in q.options if not o.is_correct)
            result[q.id] = (correct_opt, wrong_opt)
        return result


def test_mastery_endpoint_requires_auth_and_valid_subject(client):
    assert client.get("/mastery", params={"subject_id": 1}).status_code == 401
    assert client.get("/mastery").status_code == 401

    headers = _register_and_login(client)
    assert client.get("/mastery", headers=headers).status_code == 422
    assert client.get("/mastery", params={"subject_id": 999999}, headers=headers).status_code == 404


def test_initial_mastery_not_started_and_hides_bkt_parameters(client):
    subject_id, _ = _seed_toeic()
    headers = _register_and_login(client)

    r = client.get("/mastery", params={"subject_id": subject_id}, headers=headers)
    assert r.status_code == 200
    items = r.json()
    assert len(items) == 10

    raw = json.dumps(items)
    for forbidden in ("p_init", "p_learn", "p_guess", "p_slip"):
        assert forbidden not in raw

    for item in items:
        assert set(item.keys()) == {
            "skill_id",
            "skill_name",
            "p_mastery",
            "predicted_correct",
            "attempts_count",
            "status",
        }
        assert item["p_mastery"] == pytest.approx(0.20, abs=1e-3)
        assert item["predicted_correct"] == pytest.approx(0.34, abs=1e-3)
        assert item["attempts_count"] == 0
        assert item["status"] == "not_started"


def test_three_correct_answers_reach_mastered_status(client):
    subject_id, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    q_opts = _get_question_options_map(noun_id)
    headers = _register_and_login(client)

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 5},
        headers=headers,
    )
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]
    questions = r_start.json()["questions"]

    expected_trajectory = [
        (0.200, 0.600),
        (0.600, 0.890),
        (0.890, 0.977),
    ]
    for q, (exp_before, exp_after) in zip(questions[:3], expected_trajectory, strict=True):
        correct_opt_id, _ = q_opts[q["id"]]
        r_ans = client.post(
            f"/practice/sessions/{session_id}/answers",
            json={"question_id": q["id"], "option_id": correct_opt_id, "time_spent_ms": 1000},
            headers=headers,
        )
        assert r_ans.status_code == 200
        body = r_ans.json()
        assert body["is_correct"] is True
        assert body["mastery_before"] == pytest.approx(exp_before, abs=1e-3)
        assert body["mastery_after"] == pytest.approx(exp_after, abs=1e-3)
        assert body["mastery_after"] > body["mastery_before"]

    r_mastery = client.get("/mastery", params={"subject_id": subject_id}, headers=headers)
    assert r_mastery.status_code == 200
    by_skill = {item["skill_id"]: item for item in r_mastery.json()}

    noun_m = by_skill[noun_id]
    assert noun_m["p_mastery"] == pytest.approx(0.977, abs=1e-3)
    assert noun_m["predicted_correct"] == pytest.approx(
        engine.predict_correct(noun_m["p_mastery"], 0.20, 0.10), abs=1e-3
    )
    assert noun_m["attempts_count"] == 3
    assert noun_m["status"] == "mastered"

    # Untouched skills remain not_started
    for sid, item in by_skill.items():
        if sid != noun_id:
            assert item["status"] == "not_started"
            assert item["attempts_count"] == 0
            assert item["p_mastery"] == pytest.approx(0.20, abs=1e-3)


def test_wrong_and_skipped_answers_decrease_mastery(client):
    subject_id, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    adv_id = skill_map["pos_adverb"]
    noun_opts = _get_question_options_map(noun_id)
    adv_opts = _get_question_options_map(adv_id)
    headers = _register_and_login(client)

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id, adv_id], "size": 10},
        headers=headers,
    )
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]
    questions = r_start.json()["questions"]

    noun_q = next(q for q in questions if q["skill_id"] == noun_id)
    adv_q = next(q for q in questions if q["skill_id"] == adv_id)

    # 1. Wrong answer on pos_noun: 0.20 -> ~0.176
    _, wrong_opt_id = noun_opts[noun_q["id"]]
    r_wrong = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": noun_q["id"], "option_id": wrong_opt_id, "time_spent_ms": 1500},
        headers=headers,
    )
    assert r_wrong.status_code == 200
    w_body = r_wrong.json()
    assert w_body["is_correct"] is False
    assert w_body["mastery_before"] == pytest.approx(0.200, abs=1e-3)
    assert w_body["mastery_after"] == pytest.approx(0.176, abs=1e-3)
    assert w_body["mastery_after"] < w_body["mastery_before"]

    # 2. Skipped answer (option_id=None) on pos_adverb: treated as wrong (0.20 -> ~0.176)
    assert adv_q["id"] in adv_opts
    r_skip = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": adv_q["id"], "option_id": None, "time_spent_ms": 800},
        headers=headers,
    )
    assert r_skip.status_code == 200
    s_body = r_skip.json()
    assert s_body["is_correct"] is False
    assert s_body["mastery_before"] == pytest.approx(0.200, abs=1e-3)
    assert s_body["mastery_after"] == pytest.approx(0.176, abs=1e-3)
    assert s_body["mastery_after"] < s_body["mastery_before"]

    r_mastery = client.get("/mastery", params={"subject_id": subject_id}, headers=headers)
    by_skill = {item["skill_id"]: item for item in r_mastery.json()}
    for sid in (noun_id, adv_id):
        assert by_skill[sid]["p_mastery"] == pytest.approx(0.176, abs=1e-3)
        assert by_skill[sid]["attempts_count"] == 1
        assert by_skill[sid]["status"] == "learning"

    with TestSession() as db:
        rows = list(
            db.scalars(select(SkillMastery).where(SkillMastery.skill_id.in_([noun_id, adv_id])))
        )
        assert len(rows) == 2
        for row in rows:
            assert row.attempts_count == 1
            assert row.correct_count == 0


def test_mastery_is_isolated_per_user(client):
    subject_id, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    q_opts = _get_question_options_map(noun_id)

    headers_a = _register_and_login(client, email="alice@test.com")
    headers_b = _register_and_login(client, email="bob@test.com")

    # Alice answers 1 question correctly
    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 2},
        headers=headers_a,
    )
    session_id = r_start.json()["session"]["id"]
    q1_id = r_start.json()["questions"][0]["id"]
    correct_opt_id, _ = q_opts[q1_id]

    r_ans = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": q1_id, "option_id": correct_opt_id, "time_spent_ms": 1000},
        headers=headers_a,
    )
    assert r_ans.status_code == 200

    # Alice sees updated mastery
    alice_mastery = {
        item["skill_id"]: item
        for item in client.get(
            "/mastery", params={"subject_id": subject_id}, headers=headers_a
        ).json()
    }
    assert alice_mastery[noun_id]["p_mastery"] == pytest.approx(0.600, abs=1e-3)
    assert alice_mastery[noun_id]["attempts_count"] == 1
    assert alice_mastery[noun_id]["status"] == "learning"

    # Bob sees only his own untouched mastery (even if passing a spoofed user_id query param)
    bob_resp = client.get(
        "/mastery",
        params={"subject_id": subject_id, "user_id": 1},
        headers=headers_b,
    )
    assert bob_resp.status_code == 200
    bob_mastery = {item["skill_id"]: item for item in bob_resp.json()}
    assert bob_mastery[noun_id]["p_mastery"] == pytest.approx(0.200, abs=1e-3)
    assert bob_mastery[noun_id]["attempts_count"] == 0
    assert bob_mastery[noun_id]["status"] == "not_started"


def test_bkt_reads_custom_parameters_from_skill_table(client):
    """Verify BKT uses per-skill parameters from DB rather than hardcoded constants."""
    with TestSession() as db:
        subj = Subject(code="custom_subj", name="Custom Subject")
        db.add(subj)
        db.flush()
        skill = Skill(
            subject_id=subj.id,
            code="custom_skill",
            name="Custom Skill",
            p_init=0.40,
            p_learn=0.25,
            p_guess=0.10,
            p_slip=0.05,
        )
        db.add(skill)
        db.flush()
        q = Question(
            code="custom_q1",
            skill_id=skill.id,
            content="Custom question?",
            difficulty=2,
            explanation="Explanation.",
        )
        q.options = [
            QuestionOption(label="A", content="Right", is_correct=True, rationale="Correct"),
            QuestionOption(label="B", content="Wrong 1", is_correct=False, rationale="Wrong"),
            QuestionOption(label="C", content="Wrong 2", is_correct=False, rationale="Wrong"),
            QuestionOption(label="D", content="Wrong 3", is_correct=False, rationale="Wrong"),
        ]
        db.add(q)
        db.commit()
        subj_id, skill_id, q_id, correct_opt_id = subj.id, skill.id, q.id, q.options[0].id

    headers = _register_and_login(client)

    # Initial mastery uses skill.p_init = 0.40
    r_init = client.get("/mastery", params={"subject_id": subj_id}, headers=headers)
    assert r_init.status_code == 200
    init_item = r_init.json()[0]
    assert init_item["skill_id"] == skill_id
    assert init_item["p_mastery"] == pytest.approx(0.40)
    assert init_item["predicted_correct"] == pytest.approx(
        engine.predict_correct(0.40, p_guess=0.10, p_slip=0.05)
    )
    assert init_item["status"] == "not_started"

    # Answer correctly and verify update uses (0.40, 0.25, 0.10, 0.05)
    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subj_id, "size": 1},
        headers=headers,
    )
    session_id = r_start.json()["session"]["id"]
    r_ans = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": q_id, "option_id": correct_opt_id, "time_spent_ms": 1000},
        headers=headers,
    )
    assert r_ans.status_code == 200
    expected_after = engine.update(0.40, True, p_learn=0.25, p_guess=0.10, p_slip=0.05)
    assert r_ans.json()["mastery_before"] == pytest.approx(0.40)
    assert r_ans.json()["mastery_after"] == pytest.approx(expected_after)


def test_submit_answer_atomicity_rolls_back_attempt_and_mastery_on_error(client, monkeypatch):
    """If BKT update fails mid-transaction, neither Attempt nor SkillMastery is persisted."""
    subject_id, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    q_opts = _get_question_options_map(noun_id)
    headers = _register_and_login(client)

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 2},
        headers=headers,
    )
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]
    q1_id = r_start.json()["questions"][0]["id"]
    correct_opt_id, _ = q_opts[q1_id]

    def _boom(*args, **kwargs):
        raise RuntimeError("Simulated BKT failure")

    monkeypatch.setattr(practice_service.bkt_service, "apply_attempt", _boom)

    with TestSession() as db:
        sess = db.get(PracticeSession, session_id)
        user_id = sess.user_id
        with pytest.raises(RuntimeError, match="Simulated BKT failure"):
            practice_service.submit_answer(
                db,
                user_id,
                session_id,
                SubmitAnswerIn(
                    question_id=q1_id,
                    option_id=correct_opt_id,
                    time_spent_ms=1000,
                ),
            )

    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(Attempt)) == 0
        assert db.scalar(select(func.count()).select_from(SkillMastery)) == 0
        sess = db.get(PracticeSession, session_id)
        assert sess.correct == 0


def test_submit_answer_atomicity_rolls_back_when_commit_fails(client, monkeypatch):
    """If commit fails after apply_attempt flushed SkillMastery, both are rolled back."""
    subject_id, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    q_opts = _get_question_options_map(noun_id)
    headers = _register_and_login(client)

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 2},
        headers=headers,
    )
    session_id = r_start.json()["session"]["id"]
    q1_id = r_start.json()["questions"][0]["id"]
    correct_opt_id, _ = q_opts[q1_id]

    with TestSession() as db:
        sess = db.get(PracticeSession, session_id)
        user_id = sess.user_id

        def _commit_boom():
            raise RuntimeError("Simulated commit failure")

        monkeypatch.setattr(db, "commit", _commit_boom)
        with pytest.raises(RuntimeError, match="Simulated commit failure"):
            practice_service.submit_answer(
                db,
                user_id,
                session_id,
                SubmitAnswerIn(
                    question_id=q1_id,
                    option_id=correct_opt_id,
                    time_spent_ms=1000,
                ),
            )

    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(Attempt)) == 0
        assert db.scalar(select(func.count()).select_from(SkillMastery)) == 0
        sess = db.get(PracticeSession, session_id)
        assert sess.correct == 0


def test_skill_mastery_db_constraints(client):
    """Verify unique(user_id, skill_id) and check(0 <= p_mastery <= 1) at the DB level."""
    _, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    _register_and_login(client)

    with TestSession() as db:
        user_id = db.scalar(select(User.id))
        assert user_id is not None

        # 1. Valid insert and duplicate (user_id, skill_id) violates unique constraint
        db.add(SkillMastery(user_id=user_id, skill_id=noun_id, p_mastery=0.5))
        db.commit()

        db.add(SkillMastery(user_id=user_id, skill_id=noun_id, p_mastery=0.6))
        with pytest.raises(IntegrityError):
            db.flush()
        db.rollback()

        # 2. Out-of-bounds p_mastery (< 0 or > 1) violates check constraint
        adv_id = skill_map["pos_adverb"]
        for invalid_p in (-0.01, 1.01):
            db.add(SkillMastery(user_id=user_id, skill_id=adv_id, p_mastery=invalid_p))
            with pytest.raises(IntegrityError):
                db.flush()
            db.rollback()


def test_openapi_and_docs_expose_mastery_and_updated_submit_answer_schema(client):
    """Verify /docs and /openapi.json document GET /mastery and SubmitAnswerOut fields."""
    r_docs = client.get("/docs")
    assert r_docs.status_code == 200
    assert "Swagger UI" in r_docs.text

    r_schema = client.get("/openapi.json")
    assert r_schema.status_code == 200
    spec = r_schema.json()

    assert "/mastery" in spec["paths"]
    assert "get" in spec["paths"]["/mastery"]

    schemas = spec["components"]["schemas"]
    assert "SkillMasteryOut" in schemas
    mastery_props = set(schemas["SkillMasteryOut"]["properties"].keys())
    assert mastery_props == {
        "skill_id",
        "skill_name",
        "p_mastery",
        "predicted_correct",
        "attempts_count",
        "status",
    }

    submit_props = set(schemas["SubmitAnswerOut"]["properties"].keys())
    assert "mastery_before" in submit_props
    assert "mastery_after" in submit_props


def test_mastery_accumulates_across_sessions_on_one_row(client):
    """A second session continues from the stored p(L) instead of restarting at p_init."""
    subject_id, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    q_opts = _get_question_options_map(noun_id)
    headers = _register_and_login(client)

    afters = []
    for _ in range(2):
        r_start = client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 1},
            headers=headers,
        )
        assert r_start.status_code == 201
        session_id = r_start.json()["session"]["id"]
        q = r_start.json()["questions"][0]
        r_ans = client.post(
            f"/practice/sessions/{session_id}/answers",
            json={"question_id": q["id"], "option_id": q_opts[q["id"]][0], "time_spent_ms": 800},
            headers=headers,
        )
        assert r_ans.status_code == 200
        afters.append(r_ans.json())

    assert afters[0]["mastery_after"] == pytest.approx(0.600, abs=1e-3)
    assert afters[1]["mastery_before"] == pytest.approx(afters[0]["mastery_after"])
    assert afters[1]["mastery_after"] == pytest.approx(0.890, abs=1e-3)

    with TestSession() as db:
        rows = list(db.scalars(select(SkillMastery).where(SkillMastery.skill_id == noun_id)))
        assert len(rows) == 1
        assert (rows[0].attempts_count, rows[0].correct_count) == (2, 2)


def test_concurrent_first_updates_do_not_conflict_or_lose_updates(client):
    """Two transactions creating the first mastery row at once: both apply, none is lost."""
    import threading

    from app.modules.bkt import service as bkt_service

    _, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    _register_and_login(client)

    with TestSession() as setup:
        user_id = setup.scalar(select(User.id))

    tx1, tx2 = TestSession(), TestSession()
    result: dict[str, object] = {}
    try:
        skill1 = tx1.get(Skill, noun_id)
        skill2 = tx2.get(Skill, noun_id)
        first = bkt_service.apply_attempt(tx1, user_id, skill1, True)  # chưa commit

        def second():
            try:
                result["update"] = bkt_service.apply_attempt(tx2, user_id, skill2, True)
                tx2.commit()
            except Exception as exc:  # pragma: no cover - chỉ để báo lỗi rõ ràng
                result["error"] = exc

        worker = threading.Thread(target=second)
        worker.start()
        worker.join(timeout=0.5)
        assert worker.is_alive(), "tx2 phải chờ khoá của tx1"
        tx1.commit()
        worker.join(timeout=5)
        assert not worker.is_alive()
    finally:
        tx1.close()
        tx2.close()

    assert "error" not in result
    assert first.after == pytest.approx(0.600, abs=1e-3)
    assert result["update"].before == pytest.approx(first.after)
    assert result["update"].after == pytest.approx(0.890, abs=1e-3)
    with TestSession() as db:
        row = db.scalar(select(SkillMastery).where(SkillMastery.skill_id == noun_id))
        assert (row.attempts_count, row.correct_count) == (2, 2)


def test_attempt_persists_mastery_snapshot_and_predicted_correct(client):
    """Attempt stores p_mastery_before, p_mastery_after, and pre-update predicted_correct."""
    subject_id, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    q_opts = _get_question_options_map(noun_id)
    headers = _register_and_login(client)

    with TestSession() as db:
        skill = db.get(Skill, noun_id)
        p_guess, p_slip = skill.p_guess, skill.p_slip

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 3},
        headers=headers,
    )
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]
    questions = r_start.json()["questions"]

    outcomes = [
        (questions[0]["id"], q_opts[questions[0]["id"]][0]),  # correct
        (questions[1]["id"], q_opts[questions[1]["id"]][1]),  # wrong
        (questions[2]["id"], None),  # skipped
    ]
    responses = []
    for q_id, opt_id in outcomes:
        r = client.post(
            f"/practice/sessions/{session_id}/answers",
            json={"question_id": q_id, "option_id": opt_id, "time_spent_ms": 1000},
            headers=headers,
        )
        assert r.status_code == 200
        responses.append(r.json())

    with TestSession() as db:
        attempts = list(
            db.scalars(
                select(Attempt)
                .where(Attempt.session_id == session_id)
                .order_by(Attempt.answered_at, Attempt.id)
            )
        )
        assert len(attempts) == 3
        for attempt, resp in zip(attempts, responses, strict=True):
            assert attempt.p_mastery_before == pytest.approx(resp["mastery_before"])
            assert attempt.p_mastery_after == pytest.approx(resp["mastery_after"])
            expected_predicted = engine.predict_correct(attempt.p_mastery_before, p_guess, p_slip)
            assert attempt.predicted_correct == pytest.approx(expected_predicted)


def test_attempt_mastery_db_check_constraints(client):
    """DB check constraints allow NULL and [0, 1], and reject out-of-range mastery values."""
    subject_id, skill_map = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    _register_and_login(client)

    with TestSession() as db:
        user_id = db.scalar(select(User.id))
        questions = list(
            db.scalars(select(Question).where(Question.skill_id == noun_id).order_by(Question.id))
        )
        sess = PracticeSession(user_id=user_id, subject_id=subject_id, total=len(questions))
        db.add(sess)
        db.flush()

        # NULL and boundary values [0.0, 1.0] are allowed
        valid_cases = [
            (None, None, None),
            (0.0, 1.0, 0.5),
            (1.0, 0.0, 0.0),
        ]
        for q, (before, after, pred) in zip(questions[:3], valid_cases, strict=True):
            db.add(
                Attempt(
                    session_id=sess.id,
                    user_id=user_id,
                    question_id=q.id,
                    skill_id=noun_id,
                    selected_option_id=None,
                    is_correct=False,
                    time_spent_ms=500,
                    p_mastery_before=before,
                    p_mastery_after=after,
                    predicted_correct=pred,
                )
            )
        db.commit()

        # Out-of-bounds values violate check constraints on each column
        q_bad = questions[3]
        invalid_cases = [
            (-0.01, 0.5, 0.5),
            (1.01, 0.5, 0.5),
            (0.5, -0.01, 0.5),
            (0.5, 1.01, 0.5),
            (0.5, 0.5, -0.01),
            (0.5, 0.5, 1.01),
        ]
        for before, after, pred in invalid_cases:
            db.add(
                Attempt(
                    session_id=sess.id,
                    user_id=user_id,
                    question_id=q_bad.id,
                    skill_id=noun_id,
                    selected_option_id=None,
                    is_correct=False,
                    time_spent_ms=500,
                    p_mastery_before=before,
                    p_mastery_after=after,
                    predicted_correct=pred,
                )
            )
            with pytest.raises(IntegrityError):
                db.flush()
            db.rollback()
