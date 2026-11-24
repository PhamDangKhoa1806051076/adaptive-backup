"""Mục tiêu học và ghi hành vi trên trang bài học."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.security import hash_password
from app.models.activity import LearningEvent
from app.models.content import Course, Lesson
from app.models.user import Enrollment, User
from app.modules.learning.service import event_time
from scripts import seed


def _login(client, email, password):
    r = client.post("/auth/login", data={"username": email, "password": password})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def auth(client, db):
    seed.seed(db)
    return _login(client, "hocvien@example.com", "hocvien123")


@pytest.fixture
def toeic(db, auth):
    return db.scalar(select(Course).where(Course.code == "toeic"))


@pytest.fixture
def video_lesson(db, auth):
    # pos_noun_01 có video 1105 giây
    return db.scalar(select(Lesson).where(Lesson.code == "pos_noun_01"))


def test_goal_roundtrip(client, auth, toeic):
    assert client.get(f"/courses/{toeic.id}/goal", headers=auth).json() is None
    body = {"target_percent": 80, "exam_date": "2027-01-10", "daily_minutes": 30}
    r = client.put(f"/courses/{toeic.id}/goal", json=body, headers=auth)
    assert r.status_code == 200
    assert r.json()["target_percent"] == 80
    body["daily_minutes"] = 45
    client.put(f"/courses/{toeic.id}/goal", json=body, headers=auth)
    got = client.get(f"/courses/{toeic.id}/goal", headers=auth).json()
    assert (got["daily_minutes"], got["exam_date"]) == (45, "2027-01-10")


def test_goal_validation(client, auth, toeic):
    r = client.put(
        f"/courses/{toeic.id}/goal",
        json={"target_percent": 0, "daily_minutes": 30},
        headers=auth,
    )
    assert r.status_code == 422


def test_unknown_course_is_404(client, auth):
    assert client.get("/courses/99999/goal", headers=auth).status_code == 404


def _events(client, auth, lesson_id, *events):
    return client.post(f"/lessons/{lesson_id}/events", json={"events": list(events)}, headers=auth)


def test_lesson_events_are_logged_and_progress_tracks_contiguous_watching(
    client, db, auth, video_lesson
):
    r = _events(
        client,
        auth,
        video_lesson.id,
        {"type": "open"},
        {"type": "play", "position_sec": 0},
        {"type": "play", "position_sec": 15},
        {"type": "play", "position_sec": 30},
        {"type": "pause", "position_sec": 42},
    )
    assert r.status_code == 200
    p = r.json()
    assert (p["watched_sec"], p["last_position_sec"], p["duration_sec"]) == (42, 42, 1105)
    assert p["completed_at"] is None

    # Tua tới gần cuối rồi phát: không tính là đã xem
    p = _events(
        client,
        auth,
        video_lesson.id,
        {"type": "seek", "position_sec": 1000, "payload": {"from": 42}},
        {"type": "play", "position_sec": 1015},
        {"type": "ended", "position_sec": 1105},
    ).json()
    assert (p["watched_sec"], p["last_position_sec"]) == (42, 1105)
    assert p["completed_at"] is None  # chưa xem đủ 90%

    types = db.scalars(
        select(LearningEvent.type)
        .where(LearningEvent.lesson_id == video_lesson.id)
        .order_by(LearningEvent.id)
    ).all()
    assert types == ["open", "play", "play", "play", "pause", "seek", "play", "ended"]


def test_watching_to_the_end_completes_lesson_by_video(client, auth, video_lesson):
    events = [{"type": "play", "position_sec": s} for s in range(0, 1100, 20)]
    events.append({"type": "ended", "position_sec": 1105})
    for i in range(0, len(events), 50):
        p = _events(client, auth, video_lesson.id, *events[i : i + 50]).json()
    assert p["completed_via"] == "video"
    assert p["watched_sec"] == 1105


def test_manual_complete_and_it_sticks(client, auth, video_lesson):
    p = _events(client, auth, video_lesson.id, {"type": "complete"}).json()
    assert p["completed_via"] == "manual"
    first = p["completed_at"]
    p = _events(client, auth, video_lesson.id, {"type": "complete"}).json()
    assert p["completed_at"] == first
    got = client.get(f"/lessons/{video_lesson.id}/progress", headers=auth).json()
    assert got["completed_via"] == "manual"


def test_session_only_event_types_are_rejected(client, auth, video_lesson):
    r = _events(client, auth, video_lesson.id, {"type": "hint_open"})
    assert r.status_code == 422


def test_first_activity_enrolls_new_learner(client, db, auth, video_lesson):
    r = client.post(
        "/auth/register",
        json={"email": "moi@example.com", "password": "matkhau123", "full_name": "Học viên mới"},
    )
    assert r.status_code == 201
    new = _login(client, "moi@example.com", "matkhau123")
    assert _events(client, new, video_lesson.id, {"type": "open"}).status_code == 200
    user = db.scalar(select(User).where(User.email == "moi@example.com"))
    enrollment = db.scalar(select(Enrollment).where(Enrollment.user_id == user.id))
    assert enrollment.role == "learner" and enrollment.status == "active"


def test_dropped_learner_cannot_record(client, db, auth, video_lesson):
    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    for e in db.scalars(select(Enrollment).where(Enrollment.user_id == user.id)).all():
        e.status = "dropped"
    db.commit()
    assert _events(client, auth, video_lesson.id, {"type": "open"}).status_code == 403


def test_teacher_auto_enrolls_as_learner_not_course_teacher(client, db, auth, toeic, video_lesson):
    other_teacher = User(
        email="giaovien2@example.com",
        password_hash=hash_password("matkhau123"),
        full_name="Giảng viên khóa khác",
        role="teacher",
    )
    db.add(other_teacher)
    db.commit()

    headers = _login(client, "giaovien2@example.com", "matkhau123")
    assert _events(client, headers, video_lesson.id, {"type": "open"}).status_code == 200
    enrollment = db.scalar(
        select(Enrollment).where(
            Enrollment.user_id == other_teacher.id, Enrollment.course_id == toeic.id
        )
    )
    assert enrollment is not None and enrollment.role == "learner"

    learner = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    r = client.get(f"/courses/{toeic.id}/learners/{learner.id}/profile", headers=headers)
    assert r.status_code == 403


def test_event_time_trusts_client_clock_only_within_window():
    now = datetime(2026, 11, 21, 12, 0, tzinfo=UTC)
    assert event_time(None, now) == now
    assert event_time(now - timedelta(minutes=5), now) == now - timedelta(minutes=5)
    assert event_time(now - timedelta(hours=2), now) == now
    assert event_time(now + timedelta(hours=1), now) == now
