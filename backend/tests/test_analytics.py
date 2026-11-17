"""Phân tích hành vi: đoán mò, gợi ý RUSHING, phiên ngắn khi hay bỏ dở, GET /analytics/summary."""

from sqlalchemy import select

from app.models.activity import Attempt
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


def _correct_option(question_id: int) -> int:
    with TestSession() as db:
        return db.scalar(
            select(QuestionOption.id).where(
                QuestionOption.question_id == question_id, QuestionOption.is_correct.is_(True)
            )
        )


def _practice(client, headers, subject_id, skill_id, size=5):
    r = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "mode": "practice", "skill_ids": [skill_id], "size": size},
        headers=headers,
    )
    assert r.status_code == 201, r.text
    return r.json()


def _answer(client, headers, session_id, question_id, ms):
    r = client.post(
        f"/practice/sessions/{session_id}/answers",
        json={
            "question_id": question_id,
            "option_id": _correct_option(question_id),
            "time_spent_ms": ms,
        },
        headers=headers,
    )
    assert r.status_code == 200, r.text
    return r.json()


def _mastery(client, headers, subject_id, skill_id) -> dict:
    r = client.get("/mastery", params={"subject_id": subject_id}, headers=headers)
    return next(m for m in r.json() if m["skill_id"] == skill_id)


def test_rapid_guess_is_saved_but_does_not_change_mastery(client, rapid_guess_on):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)
    noun = skills["pos_noun"]
    body = _practice(client, headers, subject_id, noun)
    q1, q2 = body["questions"][0]["id"], body["questions"][1]["id"]
    sid = body["session"]["id"]

    fast = _answer(client, headers, sid, q1, 1500)  # dưới 4 s
    assert fast["is_correct"] and fast["is_rapid_guess"]
    assert fast["mastery_before"] == fast["mastery_after"]
    assert _mastery(client, headers, subject_id, noun)["attempts_count"] == 0

    normal = _answer(client, headers, sid, q2, 15_000)
    assert not normal["is_rapid_guess"]
    assert normal["mastery_after"] > normal["mastery_before"]
    assert _mastery(client, headers, subject_id, noun)["attempts_count"] == 1

    with TestSession() as db:
        flags = db.scalars(
            select(Attempt.is_rapid_guess).where(Attempt.session_id == sid).order_by(Attempt.id)
        ).all()
    assert flags == [True, False]


def test_skipped_question_is_not_a_rapid_guess(client, rapid_guess_on):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)
    body = _practice(client, headers, subject_id, skills["pos_noun"])
    r = client.post(
        f"/practice/sessions/{body['session']['id']}/answers",
        json={"question_id": body["questions"][0]["id"], "option_id": None, "time_spent_ms": 300},
        headers=headers,
    )
    assert r.status_code == 200
    assert r.json()["is_rapid_guess"] is False


def test_rushing_a_skill_suggests_its_lesson_and_shows_in_summary(client, rapid_guess_on):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)
    noun = skills["pos_noun"]
    body = _practice(client, headers, subject_id, noun)
    sid = body["session"]["id"]
    for q in body["questions"][:3]:
        _answer(client, headers, sid, q["id"], 1000)
    _answer(client, headers, sid, body["questions"][3]["id"], 20_000)

    r = client.get("/recommendations", params={"subject_id": subject_id}, headers=headers)
    assert r.status_code == 200
    reasons = [(x["reason_code"], x["action"], x["skill_id"]) for x in r.json()]
    assert ("RUSHING", "lesson", noun) in reasons

    s = client.get("/analytics/summary", params={"subject_id": subject_id}, headers=headers)
    assert s.status_code == 200, s.text
    data = s.json()
    assert data["this_week"]["questions"] == 4
    assert data["this_week"]["rapid_guess_rate"] == 0.75
    assert data["this_week"]["accuracy"] == 1.0
    assert data["this_week"]["active_days"] == 1
    assert data["last_week"]["questions"] == 0
    assert len(data["daily"]) == 14
    assert [f["skill_id"] for f in data["flags"]["rushing_skills"]] == [noun]
    assert data["flags"]["review_first"] is False


def test_adaptive_session_gets_shorter_after_abandoning(client):
    subject_id, _ = _seed_toeic()
    headers = _register_and_login(client)

    def start_adaptive():
        r = client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "mode": "adaptive", "size": 10},
            headers=headers,
        )
        assert r.status_code == 201, r.text
        return r.json()

    first = start_adaptive()
    assert first["session"]["total"] == 10
    _answer(client, headers, first["session"]["id"], first["questions"][0]["id"], 20_000)
    second = start_adaptive()  # bỏ dở phiên 1
    assert second["session"]["total"] == 10
    third = start_adaptive()  # bỏ dở phiên 2: 2/3 phiên gần nhất bỏ dở
    assert third["session"]["total"] == 5


def test_summary_requires_auth_and_valid_subject(client):
    assert client.get("/analytics/summary", params={"subject_id": 1}).status_code == 401
    headers = _register_and_login(client)
    r = client.get("/analytics/summary", params={"subject_id": 999999}, headers=headers)
    assert r.status_code == 404
