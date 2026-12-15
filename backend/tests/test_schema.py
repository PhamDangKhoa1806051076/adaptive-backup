"""Database bản v2: đủ 34 bảng, migration khớp models, ràng buộc chính hoạt động."""

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

import app.models  # noqa: F401
from app.core.db import Base
from app.models.activity import PracticeSession
from app.models.ai import AiRun
from app.models.content import Course
from app.models.user import User

EXPECTED_TABLES = {
    # 1. người dùng
    "users",
    "enrollments",
    # 2. nội dung
    "courses",
    "units",
    "skills",
    "skill_prerequisites",
    "lessons",
    "lesson_skills",
    "passages",
    "questions",
    "question_options",
    # 3. kho tri thức
    "knowledge_chunks",
    # 4. hoạt động
    "learner_goals",
    "practice_sessions",
    "practice_session_questions",
    "attempts",
    "lesson_progress",
    "learning_events",
    # 5. kết quả AI
    "ai_runs",
    "behavior_insights",
    "skill_assessments",
    "score_predictions",
    "learning_plans",
    "plan_items",
    "ai_feedback",
    "tutor_messages",
    # 6. định hướng đa môn (Tầng 1)
    "tracks",
    "track_courses",
    "course_prerequisites",
    "user_tracks",
    "user_course_background",
    "track_advices",
    # 7. tư vấn học vụ
    "student_grades",
    "support_requests",
}


def test_all_34_tables():
    assert set(Base.metadata.tables) == EXPECTED_TABLES


def test_no_postgres_enum_types(db):
    n = db.scalar(
        text(
            "SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace "
            "WHERE n.nspname = 'public' AND t.typtype = 'e'"
        )
    )
    assert n == 0


def _user(db) -> User:
    user = User(email="a@example.com", password_hash="x", full_name="A")
    db.add(user)
    db.flush()
    return user


def test_role_check_rejects_unknown_value(db):
    db.add(User(email="b@example.com", password_hash="x", full_name="B", role="superuser"))
    with pytest.raises(IntegrityError):
        db.flush()


def test_only_one_open_session_per_course(db):
    user = _user(db)
    course = Course(code="c1", title="C1", status="published")
    db.add(course)
    db.flush()
    db.add(PracticeSession(user_id=user.id, course_id=course.id, mode="practice"))
    db.flush()
    db.add(PracticeSession(user_id=user.id, course_id=course.id, mode="practice"))
    with pytest.raises(IntegrityError):
        db.flush()


def test_ai_run_queue_blocks_duplicate_pending_task(db):
    user = _user(db)
    course = Course(code="c2", title="C2")
    db.add(course)
    db.flush()
    db.add(AiRun(user_id=user.id, course_id=course.id, task="mastery", trigger="session_end"))
    db.flush()
    done = db.scalar(select(AiRun))
    done.status = "ok"
    db.add(AiRun(user_id=user.id, course_id=course.id, task="mastery", trigger="session_end"))
    db.flush()  # bản trước đã xong nên được xếp hàng tiếp
    db.add(AiRun(user_id=user.id, course_id=course.id, task="mastery", trigger="test_submit"))
    with pytest.raises(IntegrityError):
        db.flush()


def test_ai_queue_allows_one_waiting_after_one_running(db):
    user = _user(db)
    course = Course(code="c9", title="C9", status="published")
    db.add(course)
    db.flush()

    def run(status):
        return AiRun(
            user_id=user.id, course_id=course.id, task="behavior", trigger="x", status=status
        )

    db.add_all([run("running"), run("queued"), run("ok"), run("ok")])
    db.flush()
    for status in ("running", "queued"):
        with pytest.raises(IntegrityError), db.begin_nested():
            db.add(run(status))
            db.flush()
