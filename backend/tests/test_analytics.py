"""Kiểm thử API phân tích hành vi và dự báo năng lực: GET /analytics."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models.content import Question, Skill, Subject
from app.models.learning import Lesson, VideoProvider
from app.models.path import SkillReview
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


def _seed_toeic() -> tuple[int, dict[str, int], dict[str, int]]:
    with TestSession() as db:
        seed(db)
        db.commit()
        toeic = db.scalar(select(Subject).where(Subject.code == "toeic"))
        skills = db.scalars(select(Skill).where(Skill.subject_id == toeic.id)).all()
        lessons = db.scalars(select(Lesson).order_by(Lesson.id)).all()
        return (
            toeic.id,
            {s.code: s.id for s in skills},
            {lesson.code: lesson.id for lesson in lessons},
        )


def _question_options(skill_id: int) -> dict[int, tuple[int, int]]:
    with TestSession() as db:
        questions = db.scalars(
            select(Question).where(Question.skill_id == skill_id).order_by(Question.id)
        ).all()
        return {
            q.id: (
                next(o.id for o in q.options if o.is_correct),
                next(o.id for o in q.options if not o.is_correct),
            )
            for q in questions
        }


def test_analytics_requires_auth_and_valid_subject(client):
    assert client.get("/analytics", params={"subject_id": 1}).status_code == 401
    headers = _register_and_login(client)
    assert (
        client.get("/analytics", params={"subject_id": 999999}, headers=headers).status_code == 404
    )


def test_new_learner_analytics_initial_state(client):
    subject_id, skill_map, _ = _seed_toeic()
    headers = _register_and_login(client)

    r = client.get("/analytics", params={"subject_id": subject_id}, headers=headers)
    assert r.status_code == 200
    body = r.json()

    assert body["subject_id"] == subject_id
    assert body["segment"]["code"] == "NEW_EXPLORER"
    assert body["metrics"]["total_attempts"] == 0
    assert body["metrics"]["lessons_completed_count"] == 0
    assert body["metrics"]["total_lessons_count"] == 10
    assert len(body["metrics"]["daily_activity"]) == 7
    assert body["readiness"]["readiness_level"] == "starting"
    assert body["readiness"]["total_skills"] == 10
    assert body["readiness"]["not_started_skills"] == 10
    assert body["trajectory"] == []
    assert len(body["skills"]) == 10

    by_code = {s["skill_code"]: s for s in body["skills"]}
    assert by_code["pos_noun"]["depth"] == 0
    assert by_code["pos_noun"]["is_unlocked"] is True
    assert by_code["verb_passive"]["depth"] == 1
    assert by_code["verb_passive"]["is_unlocked"] is False
    assert by_code["p6_text_completion"]["depth"] == 2
    assert by_code["p6_text_completion"]["is_unlocked"] is False


def test_analytics_tracks_rapid_guessing_skip_lesson_and_trajectory(client):
    subject_id, skill_map, _ = _seed_toeic()
    noun_id = skill_map["pos_noun"]
    opts = _question_options(noun_id)
    headers = _register_and_login(client)

    # Làm 5 câu sai rất nhanh (< 4000ms) mà không mở bài giảng
    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [noun_id], "size": 5},
        headers=headers,
    )
    assert r_start.status_code == 201
    session_id = r_start.json()["session"]["id"]
    questions = r_start.json()["questions"]

    for q in questions:
        _, wrong_opt = opts[q["id"]]
        r_ans = client.post(
            f"/practice/sessions/{session_id}/answers",
            json={"question_id": q["id"], "option_id": wrong_opt, "time_spent_ms": 1200},
            headers=headers,
        )
        assert r_ans.status_code == 200

    r = client.get("/analytics", params={"subject_id": subject_id}, headers=headers)
    assert r.status_code == 200
    body = r.json()

    assert body["metrics"]["total_attempts"] == 5
    assert body["metrics"]["rapid_guess_count"] == 5
    assert body["metrics"]["rapid_guess_rate"] == pytest.approx(1.0)
    assert body["segment"]["code"] == "RUSHED_RESPONDER"

    alert_codes = {a["code"] for a in body["alerts"]}
    assert "RAPID_GUESSING" in alert_codes
    assert "SKIP_LESSON" in alert_codes

    assert len(body["trajectory"]) == 5
    assert [pt["attempt_index"] for pt in body["trajectory"]] == [1, 2, 3, 4, 5]
    assert all(pt["is_correct"] is False for pt in body["trajectory"])


def test_analytics_methodical_learner_and_review_schedule(client):
    subject_id, skill_map, lesson_map = _seed_toeic()
    tense_id = skill_map["verb_tense_basic"]
    tense_lesson_id = lesson_map["verb_tense_basic_01"]
    opts = _question_options(tense_id)
    headers = _register_and_login(client)

    with TestSession() as db:
        lesson = db.get(Lesson, tense_lesson_id)
        lesson.video_provider = VideoProvider.YOUTUBE
        lesson.video_id = "d0wV9EC3t14"
        lesson.video_source = "BBC Learning English"
        lesson.duration_sec = 100
        db.commit()

    # Xem bài giảng trước, rồi làm đúng 5 câu cẩn thận (>= 5000ms)
    assert client.post(f"/lessons/{tense_lesson_id}/open", headers=headers).status_code == 200
    assert (
        client.post(
            f"/lessons/{tense_lesson_id}/progress",
            json={"position_sec": 20, "event": "play"},
            headers=headers,
        ).status_code
        == 200
    )
    assert client.post(f"/lessons/{tense_lesson_id}/complete", headers=headers).status_code == 200

    r_start = client.post(
        "/practice/sessions",
        json={"subject_id": subject_id, "skill_ids": [tense_id], "size": 5},
        headers=headers,
    )
    session_id = r_start.json()["session"]["id"]
    for q in r_start.json()["questions"]:
        correct_opt, _ = opts[q["id"]]
        client.post(
            f"/practice/sessions/{session_id}/answers",
            json={"question_id": q["id"], "option_id": correct_opt, "time_spent_ms": 6000},
            headers=headers,
        )

    # Lùi lịch ôn để kiểm tra cảnh báo REVIEW_OVERDUE
    with TestSession() as db:
        rev = db.scalar(select(SkillReview).where(SkillReview.skill_id == tense_id))
        assert rev is not None
        rev.due_at = datetime.now(UTC) - timedelta(hours=2)
        db.commit()

    r = client.get("/analytics", params={"subject_id": subject_id}, headers=headers)
    assert r.status_code == 200
    body = r.json()

    assert body["segment"]["code"] == "METHODICAL_LEARNER"
    assert body["metrics"]["lessons_completed_count"] == 1
    assert body["metrics"]["theory_first_rate"] == pytest.approx(1.0)
    assert body["metrics"]["video_play_count"] == 1
    assert body["metrics"]["current_streak_days"] >= 1

    by_code = {s["skill_code"]: s for s in body["skills"]}
    assert by_code["verb_tense_basic"]["status"] == "mastered"
    assert by_code["verb_tense_basic"]["review_due_at"] is not None
    # Khi verb_tense_basic đã thành thạo, verb_passive và conj_vs_prep mở khóa
    assert by_code["verb_passive"]["is_unlocked"] is True
    assert by_code["conj_vs_prep"]["is_unlocked"] is True

    alert_codes = {a["code"] for a in body["alerts"]}
    assert "REVIEW_OVERDUE" in alert_codes
