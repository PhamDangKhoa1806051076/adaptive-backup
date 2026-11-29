"""API đọc nội dung khóa học: /courses, /courses/{id}, /lessons/{id}."""

import pytest
from sqlalchemy import select

from app.models.content import Course, Lesson
from scripts import seed


@pytest.fixture
def auth(client, db):
    seed.seed(db)
    r = client.post(
        "/auth/login", data={"username": "hocvien@example.com", "password": "hocvien123"}
    )
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_content_requires_login(client):
    assert client.get("/courses").status_code == 401


def test_demo_teacher_can_log_in_with_teacher_role(client, db):
    seed.seed(db)
    r = client.post(
        "/auth/login", data={"username": "giangvien@example.com", "password": "giangvien123"}
    )
    me = client.get("/auth/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"})
    assert me.json()["role"] == "teacher"


def test_list_courses(client, auth):
    r = client.get("/courses", headers=auth)
    assert r.status_code == 200
    by_code = {c["code"]: c for c in r.json()}
    assert {"toeic", "sql"} <= set(by_code) and len(by_code) == 8
    assert (
        by_code["toeic"]["unit_count"],
        by_code["toeic"]["lesson_count"],
        by_code["toeic"]["question_count"],
    ) == (5, 16, 336)
    assert (
        by_code["sql"]["unit_count"],
        by_code["sql"]["lesson_count"],
        by_code["sql"]["question_count"],
    ) == (5, 12, 240)


def test_course_detail_has_units_lessons_and_skill_graph(client, db, auth):
    sql = db.scalar(select(Course).where(Course.code == "sql"))
    r = client.get(f"/courses/{sql.id}", headers=auth)
    assert r.status_code == 200
    body = r.json()
    assert [u["code"] for u in body["units"]] == [
        "single_table",
        "aggregation",
        "joins_sets",
        "subqueries_cte",
        "dml_ddl",
    ]
    assert [lesson["code"] for lesson in body["units"][0]["lessons"]] == [
        "sql_select_01",
        "sql_where_01",
        "sql_expressions_01",
    ]
    skills = {s["code"]: s for s in body["skills"]}
    assert skills["sql_where"]["prerequisite_ids"] == [skills["sql_select"]["id"]]
    assert skills["sql_aggregate"]["prerequisite_ids"] == [skills["sql_where"]["id"]]
    assert sum(s["question_count"] for s in body["skills"]) == 240
    assert sum(s["practice_question_count"] for s in body["skills"]) == 192
    assert all(lesson["exercise_count"] == 4 for u in body["units"] for lesson in u["lessons"])
    assert "body" not in body["units"][0]["lessons"][0]


def test_lesson_detail(client, db, auth):
    lesson = db.scalar(select(Lesson).where(Lesson.code == "pos_noun_01"))
    r = client.get(f"/lessons/{lesson.id}", headers=auth)
    assert r.status_code == 200
    body = r.json()
    assert body["video"]["provider"] == "youtube"
    assert body["body"].strip()
    assert len(body["skill_ids"]) == 1
    assert body["exercise_count"] == 4

    sql_lesson = db.scalar(select(Lesson).where(Lesson.code == "sql_select_01"))
    sql_body = client.get(f"/lessons/{sql_lesson.id}", headers=auth).json()
    assert sql_body["video"]["provider"] == "youtube"

    # Bài không có video trả về video=None
    sql_lesson.video_provider = None
    sql_lesson.video_id = None
    sql_lesson.video_source = None
    sql_lesson.duration_sec = None
    db.commit()
    assert client.get(f"/lessons/{sql_lesson.id}", headers=auth).json()["video"] is None


def test_hidden_or_unpublished_content_is_not_found(client, db, auth):
    lesson = db.scalar(select(Lesson).where(Lesson.code == "sql_where_01"))
    lesson.status = "hidden"
    db.commit()
    assert client.get(f"/lessons/{lesson.id}", headers=auth).status_code == 404

    sql = db.scalar(select(Course).where(Course.code == "sql"))
    sql.status = "draft"
    db.commit()
    assert client.get(f"/courses/{sql.id}", headers=auth).status_code == 404
    assert "sql" not in [c["code"] for c in client.get("/courses", headers=auth).json()]
    assert client.get("/courses/999999", headers=auth).status_code == 404
