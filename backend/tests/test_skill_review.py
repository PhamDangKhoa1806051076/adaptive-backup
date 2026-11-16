"""Lịch ôn ngắt quãng cập nhật theo mỗi lượt trả lời (submit_answer gọi update_review)."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.models.activity import Attempt, PracticeSession
from app.models.content import Question, Skill, Subject
from app.models.mastery import SkillMastery
from app.models.path import SkillReview
from app.modules.practice import service as practice_service
from app.modules.practice.schemas import SubmitAnswerIn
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


def _seed_toeic() -> tuple[int, int]:
    """Seed the TOEIC subject and return (subject_id, id of skill pos_noun)."""
    with TestSession() as db:
        seed(db)
        db.commit()
        toeic = db.scalar(select(Subject).where(Subject.code == "toeic"))
        noun_id = db.scalar(
            select(Skill.id).where(Skill.subject_id == toeic.id, Skill.code == "pos_noun")
        )
        return toeic.id, noun_id


def _options(skill_id: int) -> dict[int, tuple[int, int]]:
    """Return {question_id: (correct_option_id, wrong_option_id)} for a skill."""
    with TestSession() as db:
        questions = db.scalars(select(Question).where(Question.skill_id == skill_id)).all()
        return {
            q.id: (
                next(o.id for o in q.options if o.is_correct),
                next(o.id for o in q.options if not o.is_correct),
            )
            for q in questions
        }


class _Learner:
    """One learner working through a 5-question session on one skill."""

    def __init__(self, client, subject_id: int, skill_id: int, email: str = "learner@test.com"):
        self.client = client
        self.headers = _register_and_login(client, email=email)
        self.opts = _options(skill_id)
        r = client.post(
            "/practice/sessions",
            json={"subject_id": subject_id, "skill_ids": [skill_id], "size": 5},
            headers=self.headers,
        )
        assert r.status_code == 201
        self.session_id = r.json()["session"]["id"]
        self.question_ids = [q["id"] for q in r.json()["questions"]]
        assert len(self.question_ids) == 5
        with TestSession() as db:
            self.user_id = db.get(PracticeSession, self.session_id).user_id

    def answer(self, index: int, correct: bool) -> dict:
        qid = self.question_ids[index]
        correct_opt, wrong_opt = self.opts[qid]
        r = self.client.post(
            f"/practice/sessions/{self.session_id}/answers",
            json={
                "question_id": qid,
                "option_id": correct_opt if correct else wrong_opt,
                "time_spent_ms": 1000,
            },
            headers=self.headers,
        )
        assert r.status_code == 200
        return r.json()


def _review(user_id: int, skill_id: int) -> SkillReview | None:
    with TestSession() as db:
        return db.scalar(
            select(SkillReview).where(
                SkillReview.user_id == user_id, SkillReview.skill_id == skill_id
            )
        )


def _set_due_at(user_id: int, skill_id: int, due_at: datetime) -> None:
    with TestSession() as db:
        row = db.scalar(
            select(SkillReview).where(
                SkillReview.user_id == user_id, SkillReview.skill_id == skill_id
            )
        )
        row.due_at = due_at
        db.commit()


def test_mastering_a_skill_creates_review_due_in_one_day(client):
    subject_id, noun_id = _seed_toeic()
    learner = _Learner(client, subject_id, noun_id)

    learner.answer(0, correct=True)
    learner.answer(1, correct=True)
    assert _review(learner.user_id, noun_id) is None  # p ≈ 0.89, chưa thành thạo

    before = datetime.now(UTC)
    body = learner.answer(2, correct=True)
    assert body["mastery_after"] >= 0.95

    row = _review(learner.user_id, noun_id)
    assert row is not None
    assert row.interval_days == 1.0
    assert row.reps == 0
    assert row.last_reviewed_at is None
    assert before + timedelta(days=1) <= row.due_at <= datetime.now(UTC) + timedelta(days=1)


def test_due_review_answered_correctly_grows_interval_then_waits(client):
    subject_id, noun_id = _seed_toeic()
    learner = _Learner(client, subject_id, noun_id)
    for i in range(3):
        learner.answer(i, correct=True)

    _set_due_at(learner.user_id, noun_id, datetime.now(UTC) - timedelta(days=1))
    learner.answer(3, correct=True)

    row = _review(learner.user_id, noun_id)
    assert row.interval_days == 2.5
    assert row.reps == 1
    assert row.last_reviewed_at is not None
    assert row.due_at == row.last_reviewed_at + timedelta(days=2.5)

    # Chưa đến hạn: trả lời thêm không đổi lịch
    learner.answer(4, correct=True)
    again = _review(learner.user_id, noun_id)
    assert (again.interval_days, again.reps, again.due_at) == (2.5, 1, row.due_at)


def test_falling_below_mastery_removes_review(client):
    subject_id, noun_id = _seed_toeic()
    learner = _Learner(client, subject_id, noun_id)
    for i in range(3):
        learner.answer(i, correct=True)
    assert _review(learner.user_id, noun_id) is not None

    body = learner.answer(3, correct=False)
    assert body["mastery_after"] < 0.95
    assert _review(learner.user_id, noun_id) is None


def test_review_schedule_is_per_learner(client):
    subject_id, noun_id = _seed_toeic()
    first = _Learner(client, subject_id, noun_id, email="a@test.com")
    for i in range(3):
        first.answer(i, correct=True)
    fixed_due = datetime(2030, 1, 1, tzinfo=UTC)
    _set_due_at(first.user_id, noun_id, fixed_due)

    second = _Learner(client, subject_id, noun_id, email="b@test.com")
    for i in range(3):
        second.answer(i, correct=True)
    second.answer(3, correct=False)

    mine = _review(first.user_id, noun_id)
    assert (mine.interval_days, mine.reps, mine.due_at) == (1.0, 0, fixed_due)
    assert _review(second.user_id, noun_id) is None
    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(SkillReview)) == 1


def test_submit_answer_uses_given_now_for_attempt_and_review(client):
    subject_id, noun_id = _seed_toeic()
    learner = _Learner(client, subject_id, noun_id)
    learner.answer(0, correct=True)
    learner.answer(1, correct=True)

    now = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
    qid = learner.question_ids[2]
    with TestSession() as db:
        practice_service.submit_answer(
            db,
            learner.user_id,
            learner.session_id,
            SubmitAnswerIn(question_id=qid, option_id=learner.opts[qid][0], time_spent_ms=1000),
            now=now,
        )

    row = _review(learner.user_id, noun_id)
    assert row.due_at == now + timedelta(days=1)
    with TestSession() as db:
        answered_at = db.scalar(select(Attempt.answered_at).where(Attempt.question_id == qid))
    assert answered_at == now


def test_review_failure_rolls_back_attempt_and_mastery(client, monkeypatch):
    subject_id, noun_id = _seed_toeic()
    learner = _Learner(client, subject_id, noun_id)

    def _boom(*args, **kwargs):
        raise RuntimeError("Simulated review failure")

    monkeypatch.setattr(practice_service.path_service, "update_review", _boom)

    qid = learner.question_ids[0]
    with TestSession() as db:
        with pytest.raises(RuntimeError, match="Simulated review failure"):
            practice_service.submit_answer(
                db,
                learner.user_id,
                learner.session_id,
                SubmitAnswerIn(question_id=qid, option_id=learner.opts[qid][0], time_spent_ms=1000),
            )

    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(Attempt)) == 0
        assert db.scalar(select(func.count()).select_from(SkillMastery)) == 0
        assert db.get(PracticeSession, learner.session_id).correct == 0
