"""Kế hoạch "Hôm nay": dựng theo mục tiêu, giữ cố định trong ngày, tự đánh dấu xong."""

from datetime import date, timedelta

from sqlalchemy import select

from app.models.content import QuestionOption, Subject
from scripts.seed_toeic import seed
from tests.conftest import TestSession


def _login(client, email="today@test.com"):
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


def test_today_without_goal_starts_with_first_lesson(client):
    sid = _seed()
    h = _login(client)
    r = client.get(f"/subjects/{sid}/today", headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["plan_status"] == "no_goal" and body["budget_minutes"] == 20
    assert body["tasks"], body
    assert body["tasks"][0]["kind"] == "lesson"
    assert body["planned_minutes"] >= 20 or len(body["tasks"]) == 6
    assert body["done_minutes"] == 0
    # Gọi lại cùng ngày: giữ nguyên danh sách
    again = client.get(f"/subjects/{sid}/today", headers=h).json()
    assert [t["key"] for t in again["tasks"]] == [t["key"] for t in body["tasks"]]
    assert client.get("/subjects/9999/today", headers=h).status_code == 404


def test_goal_change_rebuilds_and_raises_budget(client):
    sid = _seed()
    h = _login(client)
    client.get(f"/subjects/{sid}/today", headers=h)
    # Mục tiêu cao, thi sau 3 ngày, 10 phút/ngày: đang thiếu nên nâng số phút hôm nay
    exam = (date.today() + timedelta(days=3)).isoformat()
    client.put(
        f"/subjects/{sid}/goal",
        json={"target_percent": 80, "exam_date": exam, "daily_minutes": 10},
        headers=h,
    )
    body = client.get(f"/subjects/{sid}/today", headers=h).json()
    assert body["plan_status"] == "behind"
    assert body["budget_minutes"] > 10
    # Còn ít ngày đến ngày thi: có thi thử, đặt lên đầu
    kinds = [t["kind"] for t in body["tasks"]]
    assert "mock" in kinds and kinds.index("mock") == 0
    assert sum(t["minutes"] for t in body["tasks"]) == body["planned_minutes"]


def test_practice_marks_task_done(client):
    sid = _seed()
    h = _login(client)
    client.put(
        f"/subjects/{sid}/goal",
        json={"target_percent": 70, "exam_date": None, "daily_minutes": 60},
        headers=h,
    )
    body = client.get(f"/subjects/{sid}/today", headers=h).json()
    task = next(t for t in body["tasks"] if t["kind"] == "practice")
    r = client.post(
        "/practice/sessions",
        json={"subject_id": sid, "mode": "practice", "skill_ids": [task["skill_id"]], "size": 10},
        headers=h,
    )
    session = r.json()
    for q in session["questions"][: task["size"] // 2]:
        a = client.post(
            f"/practice/sessions/{session['session']['id']}/answers",
            json={"question_id": q["id"], "option_id": _correct(q["id"]), "time_spent_ms": 20000},
            headers=h,
        )
        assert a.status_code == 200, a.text
    after = client.get(f"/subjects/{sid}/today", headers=h).json()
    done = {t["key"]: t["done"] for t in after["tasks"]}
    assert done[task["key"]] is True
    assert after["done_minutes"] >= task["minutes"]
