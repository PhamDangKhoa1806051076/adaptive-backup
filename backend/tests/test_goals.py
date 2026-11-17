"""Mục tiêu, kiểm tra đầu vào (placement), kế hoạch và dự đoán thi thử."""

from datetime import date, timedelta

from sqlalchemy import select

from app.models.content import QuestionOption, Skill, Subject
from app.modules.goals.service import simulate_questions_needed
from scripts.seed_toeic import seed
from tests.conftest import TestSession


def _login(client, email="goal@test.com"):
    client.post(
        "/auth/register",
        json={"email": email, "password": "matkhau123", "full_name": "Hoc Vien"},
    )
    tok = client.post("/auth/login", data={"username": email, "password": "matkhau123"})
    return {"Authorization": f"Bearer {tok.json()['access_token']}"}


def _seed() -> int:
    with TestSession() as db:
        seed(db)
        db.commit()
        return db.scalar(select(Subject.id).where(Subject.code == "toeic"))


def _correct(question_id: int) -> int:
    with TestSession() as db:
        return db.scalar(
            select(QuestionOption.id).where(
                QuestionOption.question_id == question_id, QuestionOption.is_correct.is_(True)
            )
        )


def test_goal_roundtrip_and_plan(client):
    sid = _seed()
    h = _login(client)
    state = client.get(f"/subjects/{sid}/goal", headers=h).json()
    assert state == {"goal": None, "placement": None}
    plan = client.get(f"/subjects/{sid}/plan", headers=h).json()
    assert plan["status"] == "no_goal"
    assert plan["mock_size"] == 20 and 0 < plan["mock_expected_correct"] < 20

    exam = (date.today() + timedelta(days=30)).isoformat()
    r = client.put(
        f"/subjects/{sid}/goal",
        json={"target_percent": 80, "exam_date": exam, "daily_minutes": 30},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["target_percent"] == 80
    plan = client.get(f"/subjects/{sid}/plan", headers=h).json()
    assert plan["status"] in {"on_track", "behind"}
    assert plan["questions_needed"] > 0 and plan["minutes_needed_per_day"] > 0
    assert plan["days_left"] in (29, 30, 31)

    r = client.put(
        f"/subjects/{sid}/goal",
        json={"target_percent": 99, "exam_date": None, "daily_minutes": 30},
        headers=h,
    )
    assert client.get(f"/subjects/{sid}/plan", headers=h).json()["status"] == "unreachable"
    bad = client.put(
        f"/subjects/{sid}/goal",
        json={"target_percent": 0, "daily_minutes": 30},
        headers=h,
    )
    assert bad.status_code == 422


def test_placement_covers_every_skill_without_learning(client):
    sid = _seed()
    h = _login(client)
    r = client.post("/practice/sessions", json={"subject_id": sid, "mode": "placement"}, headers=h)
    assert r.status_code == 201, r.text
    body = r.json()
    with TestSession() as db:
        skills = {s.id: s for s in db.scalars(select(Skill).where(Skill.subject_id == sid))}
    assert {q["skill_id"] for q in body["questions"]} == set(skills)
    session_id = body["session"]["id"]
    q = body["questions"][0]
    a = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={"question_id": q["id"], "option_id": _correct(q["id"]), "time_spent_ms": 9000},
        headers=h,
    ).json()
    skill = skills[q["skill_id"]]
    # Không cộng p_learn: bằng chứng đúng thuần Bayes
    p0 = skill.p_init
    expected = p0 * (1 - skill.p_slip) / (p0 * (1 - skill.p_slip) + (1 - p0) * skill.p_guess)
    assert abs(a["mastery_after"] - expected) < 1e-9
    client.post(f"/practice/sessions/{session_id}/finish", headers=h)
    state = client.get(f"/subjects/{sid}/goal", headers=h).json()
    assert state["placement"]["session_id"] == session_id
    assert state["placement"]["finished_at"] is not None


def test_mock_stores_prediction(client):
    sid = _seed()
    h = _login(client)
    r = client.post(
        "/practice/sessions", json={"subject_id": sid, "mode": "mock", "size": 20}, headers=h
    )
    s = r.json()["session"]
    assert 0 < s["predicted_correct"] < 20 and s["predicted_sd"] > 0
    listed = client.get(f"/practice/sessions?subject_id={sid}", headers=h).json()
    assert listed[0]["predicted_correct"] == s["predicted_correct"]


def test_simulation_needs_more_questions_for_higher_target(db):  # db: dọn dữ liệu sau test
    _seed()
    with TestSession() as db:
        skills = list(db.scalars(select(Skill)))
        low, ok_low = simulate_questions_needed(skills, {}, 0.6)
        high, ok_high = simulate_questions_needed(skills, {}, 0.8)
        assert ok_low and ok_high and 0 < low < high
        mastered = {s.id: 0.99 for s in skills}
        assert simulate_questions_needed(skills, mastered, 0.8) == (0, True)
