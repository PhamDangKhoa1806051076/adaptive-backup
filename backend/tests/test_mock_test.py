"""Thi thử: POST /practice/sessions với mode = "mock" (trộn mọi kỹ năng, giới hạn thời gian)."""

from datetime import datetime, timedelta

from sqlalchemy import func, select, update

from app.models.activity import MOCK_SECONDS_PER_QUESTION, PracticeSession
from app.models.content import QuestionOption, Skill, Subject
from scripts.seed_toeic import seed
from tests.conftest import TestSession


def _register_and_login(client, email="learner@test.com", password="matkhau123"):
    r = client.post(
        "/auth/register",
        json={"email": email, "password": password, "full_name": "Hoc Vien"},
    )
    assert r.status_code == 201
    tok = client.post("/auth/login", data={"username": email, "password": password})
    assert tok.status_code == 200
    return {"Authorization": f"Bearer {tok.json()['access_token']}"}


def _seed_toeic() -> tuple[int, dict[str, int]]:
    with TestSession() as db:
        seed(db)
        db.commit()
        toeic = db.scalar(select(Subject).where(Subject.code == "toeic"))
        skills = db.scalars(select(Skill).where(Skill.subject_id == toeic.id)).all()
        return toeic.id, {s.code: s.id for s in skills}


def _start_mock(client, headers, subject_id, size=20):
    return client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "mode": "mock", "size": size},
        headers=headers,
    )


def _shift_start(session_id: int, seconds_ago: int) -> None:
    """Lùi giờ bắt đầu của phiên để giả lập thời gian đã trôi qua."""
    with TestSession() as db:
        started = db.scalar(
            select(PracticeSession.started_at).where(PracticeSession.id == session_id)
        )
        db.execute(
            update(PracticeSession)
            .where(PracticeSession.id == session_id)
            .values(started_at=started - timedelta(seconds=seconds_ago))
        )
        db.commit()


def _first_option(question: dict) -> dict:
    return {
        "question_id": question["id"],
        "option_id": question["options"][0]["id"],
        "time_spent_ms": 1000,
    }


def test_mock_rejects_skill_ids(client):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)
    r = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "mode": "mock", "skill_ids": [skills["pos_noun"]]},
        headers=headers,
    )
    assert r.status_code == 422


def test_mock_mixes_skills_and_has_deadline(client):
    subject_id, _ = _seed_toeic()
    headers = _register_and_login(client)

    r = _start_mock(client, headers, subject_id)
    assert r.status_code == 201, r.text
    body = r.json()
    session = body["session"]
    assert session["mode"] == "mock"
    assert 1 <= session["total"] <= 20
    assert len(body["questions"]) == session["total"]
    # Trộn nhiều kỹ năng, không chỉ một bài
    assert len({q["skill_id"] for q in body["questions"]}) > 1

    started = datetime.fromisoformat(session["started_at"])
    deadline = datetime.fromisoformat(session["deadline_at"])
    assert deadline - started == timedelta(seconds=session["total"] * MOCK_SECONDS_PER_QUESTION)

    # Danh sách phiên cũng trả hạn nộp; phiên thường không có hạn
    listed = client.get("/practice/sessions", headers=headers).json()
    assert listed[0]["deadline_at"] == session["deadline_at"]

    practice = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "mode": "practice", "size": 5},
        headers=headers,
    ).json()
    assert practice["session"]["deadline_at"] is None


def test_mock_accepts_answers_in_time_and_scores_on_finish(client):
    subject_id, _ = _seed_toeic()
    headers = _register_and_login(client)
    body = _start_mock(client, headers, subject_id, size=10).json()
    sid = body["session"]["id"]

    for q in body["questions"]:
        r = client.post(f"/practice/sessions/{sid}/answers", json=_first_option(q), headers=headers)
        assert r.status_code == 200, r.text

    with TestSession() as db:
        picked = [q["options"][0]["id"] for q in body["questions"]]
        expected_correct = db.scalar(
            select(func.count())
            .select_from(QuestionOption)
            .where(QuestionOption.id.in_(picked), QuestionOption.is_correct.is_(True))
        )

    fin = client.post(f"/practice/sessions/{sid}/finish", headers=headers)
    assert fin.status_code == 200
    result = fin.json()
    assert result["total"] == body["session"]["total"]
    assert result["answered"] == body["session"]["total"]
    assert result["correct"] == expected_correct


def test_mock_rejects_answer_after_deadline(client):
    subject_id, _ = _seed_toeic()
    headers = _register_and_login(client)
    body = _start_mock(client, headers, subject_id, size=10).json()
    sid = body["session"]["id"]
    total = body["session"]["total"]
    q1, q2 = body["questions"][0], body["questions"][1]

    # Còn trong 30 giây bù trễ: vẫn nhận
    _shift_start(sid, total * MOCK_SECONDS_PER_QUESTION + 10)
    ok = client.post(f"/practice/sessions/{sid}/answers", json=_first_option(q1), headers=headers)
    assert ok.status_code == 200, ok.text

    # Quá hạn: từ chối, nhưng vẫn nộp bài được để xem kết quả
    _shift_start(sid, 60)
    late = client.post(f"/practice/sessions/{sid}/answers", json=_first_option(q2), headers=headers)
    assert late.status_code == 409
    assert "hết giờ" in late.json()["detail"]

    fin = client.post(f"/practice/sessions/{sid}/finish", headers=headers)
    assert fin.status_code == 200
    assert fin.json()["answered"] == 1
    assert fin.json()["unanswered"] == total - 1


def test_practice_session_has_no_time_limit(client):
    subject_id, _ = _seed_toeic()
    headers = _register_and_login(client)
    body = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "mode": "practice", "size": 5},
        headers=headers,
    ).json()
    sid = body["session"]["id"]
    _shift_start(sid, 24 * 3600)
    r = client.post(
        f"/practice/sessions/{sid}/answers",
        json=_first_option(body["questions"][0]),
        headers=headers,
    )
    assert r.status_code == 200
