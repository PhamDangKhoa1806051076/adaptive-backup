import json
import shutil

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.core.db import Base
from app.models.activity import Attempt, PracticeSession
from app.models.content import Question, QuestionOption, Skill, Subject
from app.models.user import User
from scripts.seed_toeic import DEFAULT_DATA_DIR, seed
from tests.conftest import TestSession, engine


@pytest.fixture
def db():
    session = TestSession()
    try:
        yield session
    finally:
        session.rollback()
        session.close()
        with engine.begin() as c:
            for t in reversed(Base.metadata.sorted_tables):
                c.execute(t.delete())


def _count(db, model, *where):
    return db.scalar(select(func.count()).select_from(model).where(*where))


def test_seed_loads_data_and_is_idempotent(db):
    first = seed(db)
    db.commit()
    assert first["subjects_created"] == 1
    assert first["skills_created"] >= 8
    assert first["questions_created"] >= 10

    second = seed(db)
    db.commit()
    assert sum(second.values()) == 0
    assert _count(db, Subject) == 1
    assert _count(db, Skill) == first["skills_created"]
    assert _count(db, Question) == first["questions_created"]
    assert _count(db, QuestionOption) == 4 * first["questions_created"]

    for question in db.scalars(select(Question)):
        assert [o.label for o in question.options] == ["A", "B", "C", "D"]
        assert sum(o.is_correct for o in question.options) == 1


def test_seed_updates_changed_and_deactivates_removed_questions(db, tmp_path):
    seed(db)
    db.commit()

    data_dir = tmp_path / "toeic"
    shutil.copytree(DEFAULT_DATA_DIR, data_dir)
    questions = json.loads((data_dir / "questions.json").read_text(encoding="utf-8"))
    removed = questions.pop()
    questions[0]["explanation"] = "Giải thích đã sửa."
    (data_dir / "questions.json").write_text(json.dumps(questions, ensure_ascii=False))

    stats = seed(db, data_dir)
    db.commit()
    assert stats["questions_updated"] == 1
    assert stats["questions_deactivated"] == 1
    assert "questions_created" not in stats

    edited = db.scalar(select(Question).where(Question.code == questions[0]["code"]))
    assert edited.explanation == "Giải thích đã sửa."
    gone = db.scalar(select(Question).where(Question.code == removed["code"]))
    assert gone.is_active is False


def test_question_difficulty_must_be_between_1_and_3(db):
    seed(db)
    db.commit()
    skill = db.scalars(select(Skill)).first()
    db.add(Question(code="bad_diff", skill=skill, content="x", difficulty=4, explanation="x"))
    with pytest.raises(IntegrityError):
        db.flush()


def test_attempt_is_unique_per_session_and_question(db):
    seed(db)
    user = User(email="learner@example.com", password_hash="x", full_name="Học viên")
    db.add(user)
    db.flush()
    question = db.scalars(select(Question)).first()
    session = PracticeSession(user_id=user.id, subject_id=question.skill.subject_id)
    db.add(session)
    db.flush()

    def attempt():
        return Attempt(
            session_id=session.id,
            user_id=user.id,
            question_id=question.id,
            skill_id=question.skill_id,
            selected_option_id=question.options[0].id,
            is_correct=question.options[0].is_correct,
            time_spent_ms=1500,
        )

    db.add(attempt())
    db.flush()
    db.add(attempt())
    with pytest.raises(IntegrityError):
        db.flush()
