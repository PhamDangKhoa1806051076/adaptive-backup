"""API gợi ý lộ trình: GET /recommendations và POST /recommendations/{id}/accept."""

from sqlalchemy import event, func, select
from sqlalchemy.engine import Engine

from app.models.content import Skill, Subject
from app.models.learning import Lesson
from app.models.path import Recommendation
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


def _first_lesson_id(skill_id: int) -> int:
    with TestSession() as db:
        return db.scalar(
            select(Lesson.id)
            .where(Lesson.skill_id == skill_id, Lesson.is_active.is_(True))
            .order_by(Lesson.position, Lesson.id)
            .limit(1)
        )


def _count_rows() -> int:
    with TestSession() as db:
        return db.scalar(select(func.count()).select_from(Recommendation))


def _get(client, headers, subject_id):
    r = client.get("/recommendations", params={"subject_id": subject_id}, headers=headers)
    assert r.status_code == 200
    return r.json()


def test_requires_auth_and_existing_subject(client):
    assert client.get("/recommendations", params={"subject_id": 1}).status_code == 401
    assert client.post("/recommendations/1/accept").status_code == 401

    headers = _register_and_login(client)
    r = client.get("/recommendations", params={"subject_id": 999}, headers=headers)
    assert r.status_code == 404


def test_new_learner_gets_new_lesson_of_root_skill_and_it_is_logged(client):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)

    items = _get(client, headers, subject_id)

    assert 1 <= len(items) <= 3
    main = items[0]
    assert main["rank"] == 0
    assert main["reason_code"] == "NEW_LESSON"
    assert main["action"] == "lesson"
    assert main["skill_id"] == skills["pos_noun"]
    assert main["lesson_id"] == _first_lesson_id(skills["pos_noun"])
    assert main["session_id"] is None
    assert main["p_mastery"] == 0.2
    assert main["skill_name"] in main["message"]
    assert main["message"].startswith("Bắt đầu với bài giảng")
    assert [i["rank"] for i in items] == list(range(len(items)))

    with TestSession() as db:
        rows = db.scalars(select(Recommendation).order_by(Recommendation.rank)).all()
        assert [r.id for r in rows] == [i["id"] for i in items]
        assert rows[0].reason_code == "NEW_LESSON"
        assert rows[0].p_mastery == 0.2
        assert all(r.accepted_at is None for r in rows)


def test_same_suggestions_are_not_logged_twice_but_changes_are(client):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)

    first = _get(client, headers, subject_id)
    n = _count_rows()
    again = _get(client, headers, subject_id)
    assert [i["id"] for i in again] == [i["id"] for i in first]
    assert _count_rows() == n

    # Mở bài của gợi ý chính: trạng thái đổi nên ghi bộ mới
    lesson_id = first[0]["lesson_id"]
    assert client.post(f"/lessons/{lesson_id}/open", headers=headers).status_code == 200
    changed = _get(client, headers, subject_id)
    assert changed[0]["reason_code"] == "WEAKEST"
    assert changed[0]["skill_id"] == skills["pos_noun"]
    assert changed[0]["action"] == "practice"
    assert changed[0]["message"].startswith(changed[0]["skill_name"])
    assert _count_rows() == n + len(changed)
    assert changed[0]["id"] not in {i["id"] for i in first}


def test_accepted_set_is_logged_again_on_next_load(client):
    subject_id, _ = _seed_toeic()
    headers = _register_and_login(client)

    first = _get(client, headers, subject_id)
    r = client.post(f"/recommendations/{first[0]['id']}/accept", headers=headers)
    assert r.status_code == 200

    again = _get(client, headers, subject_id)
    assert [i["reason_code"] for i in again] == [i["reason_code"] for i in first]
    assert again[0]["id"] != first[0]["id"]


def test_accept_is_set_once_and_private(client):
    subject_id, _ = _seed_toeic()
    owner = _register_and_login(client, email="a@test.com")
    other = _register_and_login(client, email="b@test.com")
    rec_id = _get(client, owner, subject_id)[0]["id"]

    r1 = client.post(f"/recommendations/{rec_id}/accept", headers=owner)
    assert r1.status_code == 200
    assert r1.json()["id"] == rec_id
    r2 = client.post(f"/recommendations/{rec_id}/accept", headers=owner)
    assert r2.status_code == 200
    assert r2.json()["accepted_at"] == r1.json()["accepted_at"]

    assert client.post(f"/recommendations/{rec_id}/accept", headers=other).status_code == 404
    assert client.post("/recommendations/999999/accept", headers=owner).status_code == 404


def test_open_session_is_suggested_first(client):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)
    r = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [skills["pos_noun"]], "size": 5},
        headers=headers,
    )
    assert r.status_code == 201
    session_id = r.json()["session"]["id"]

    main = _get(client, headers, subject_id)[0]
    assert main["reason_code"] == "RESUME"
    assert main["action"] == "resume"
    assert main["session_id"] == session_id
    assert main["skill_id"] is None and main["p_mastery"] is None
    assert main["message"] == "Bạn còn phiên luyện tập dở, đã làm 0/5 câu."


def test_learners_do_not_see_each_others_suggestions(client):
    subject_id, _ = _seed_toeic()
    a = _register_and_login(client, email="a@test.com")
    b = _register_and_login(client, email="b@test.com")

    a_items = _get(client, a, subject_id)
    lesson_id = a_items[0]["lesson_id"]
    assert client.post(f"/lessons/{lesson_id}/open", headers=a).status_code == 200

    b_items = _get(client, b, subject_id)
    assert b_items[0]["reason_code"] == "NEW_LESSON"  # việc A mở bài không ảnh hưởng B
    assert not {i["id"] for i in a_items} & {i["id"] for i in b_items}


def test_subject_without_skills_returns_empty_list(client):
    with TestSession() as db:
        empty = Subject(code="empty", name="Môn trống")
        db.add(empty)
        db.commit()
        subject_id = empty.id
    headers = _register_and_login(client)

    assert _get(client, headers, subject_id) == []
    assert _count_rows() == 0


def test_query_count_does_not_grow_with_activity(client):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)
    for code in ("pos_noun", "pos_adverb"):
        r = client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "skill_ids": [skills[code]], "size": 5},
            headers=headers,
        )
        for q in r.json()["questions"]:
            client.post(
                f"/practice/sessions/{r.json()['session']['id']}/answers",
                json={"question_id": q["id"], "option_id": None, "time_spent_ms": 500},
                headers=headers,
            )

    statements: list[str] = []

    def _count(conn, cursor, statement, *args):
        statements.append(statement)

    event.listen(Engine, "before_cursor_execute", _count)
    try:
        _get(client, headers, subject_id)
    finally:
        event.remove(Engine, "before_cursor_execute", _count)
    # xác thực + khoá + 6 truy vấn trạng thái + bộ gợi ý cũ + ghi bộ mới: cố định, không N+1
    assert 0 < len(statements) <= 12, statements
