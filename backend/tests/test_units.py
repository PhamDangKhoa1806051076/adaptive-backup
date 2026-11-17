"""Chương (units) và kiểm tra chương (mode unit_test)."""

from sqlalchemy import select

from app.models.content import QuestionOption, Skill, Subject, Unit
from scripts.seed_toeic import seed
from tests.conftest import TestSession


def _login(client, email="unit@test.com"):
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


def _correct_option(question_id: int) -> int:
    with TestSession() as db:
        return db.scalar(
            select(QuestionOption.id).where(
                QuestionOption.question_id == question_id, QuestionOption.is_correct.is_(True)
            )
        )


def test_units_list_chapters_in_order_with_skills(client):
    sid = _seed()
    headers = _login(client)
    r = client.get(f"/subjects/{sid}/units", headers=headers)
    assert r.status_code == 200
    units = r.json()
    assert [u["code"] for u in units] == [
        "word_forms",
        "verbs",
        "pronouns_clauses",
        "linking_vocab",
        "part6",
    ]
    assert [u["position"] for u in units] == [1, 2, 3, 4, 5]
    assert all(u["test"] is None for u in units)
    with TestSession() as db:
        codes = {s.id: s.code for s in db.scalars(select(Skill))}
    assert [codes[i] for i in units[0]["skill_ids"]] == ["pos_noun", "pos_adverb", "comparative"]

    skills = client.get(f"/subjects/{sid}/skills", headers=headers).json()
    assert all(s["unit_id"] is not None for s in skills)


def test_units_unknown_subject_is_404(client):
    headers = _login(client)
    assert client.get("/subjects/999999/units", headers=headers).status_code == 404


def test_seed_is_idempotent_for_units(db):  # db: dọn dữ liệu sau test
    _seed()
    with TestSession() as db:
        stats = seed(db)
        db.commit()
        assert stats["units_created"] == 0 and stats["skills_placed"] == 0
        assert db.scalar(select(Unit).where(Unit.code == "verbs")).position == 2


def test_unit_test_uses_only_unit_skills_and_records_result(client):
    sid = _seed()
    headers = _login(client)
    unit = client.get(f"/subjects/{sid}/units", headers=headers).json()[1]
    r = client.post(
        "/practice/sessions",
        json={"subject_id": sid, "mode": "unit_test", "unit_id": unit["id"], "size": 10},
        headers=headers,
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["session"]["mode"] == "unit_test"
    assert body["session"]["unit_id"] == unit["id"]
    assert body["session"]["deadline_at"] is None
    assert len(body["questions"]) == 10
    assert {q["skill_id"] for q in body["questions"]} <= set(unit["skill_ids"])

    session_id = body["session"]["id"]
    for q in body["questions"]:
        a = client.post(
            f"/practice/sessions/{session_id}/answers",
            json={
                "question_id": q["id"],
                "option_id": _correct_option(q["id"]),
                "time_spent_ms": 9000,
            },
            headers=headers,
        )
        assert a.status_code == 200, a.text
    assert (
        client.post(f"/practice/sessions/{session_id}/finish", headers=headers).status_code == 200
    )

    units = client.get(f"/subjects/{sid}/units", headers=headers).json()
    test = units[1]["test"]
    assert test["attempts"] == 1
    assert test["best_correct"] == 10 and test["best_total"] == 10
    assert test["passed"] is True
    assert units[0]["test"] is None

    listed = client.get(f"/practice/sessions?subject_id={sid}", headers=headers).json()
    assert listed[0]["unit_id"] == unit["id"]


def test_unit_test_validation(client):
    sid = _seed()
    headers = _login(client)
    r = client.post(
        "/practice/sessions", json={"subject_id": sid, "mode": "unit_test"}, headers=headers
    )
    assert r.status_code == 422
    r = client.post(
        "/practice/sessions",
        json={"subject_id": sid, "mode": "practice", "unit_id": 1},
        headers=headers,
    )
    assert r.status_code == 422
    r = client.post(
        "/practice/sessions",
        json={"subject_id": sid, "mode": "unit_test", "unit_id": 999999},
        headers=headers,
    )
    assert r.status_code == 404
