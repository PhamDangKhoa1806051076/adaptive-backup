"""Phiên luyện thông minh: POST /practice/sessions với mode = "adaptive"."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from app.models.activity import PracticeSession
from app.models.content import Question, Skill, Subject
from app.models.mastery import SkillMastery
from app.models.path import SkillReview
from app.models.user import User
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


def _start(client, headers, payload):
    return client.post("/practice/sessions", json=payload, headers=headers)


def _skill_of_questions(question_ids: list[int]) -> list[int]:
    with TestSession() as db:
        by_id = dict(
            db.execute(
                select(Question.id, Question.skill_id).where(Question.id.in_(question_ids))
            ).all()
        )
    return [by_id[qid] for qid in question_ids]


def _make_due_for_review(email: str, skill_id: int, days_overdue: float) -> None:
    """Đặt kỹ năng ở trạng thái đã thành thạo và quá hạn ôn."""
    with TestSession() as db:
        user_id = db.scalar(select(User.id).where(User.email == email))
        db.add(
            SkillMastery(
                user_id=user_id,
                skill_id=skill_id,
                p_mastery=0.97,
                attempts_count=3,
                correct_count=3,
            )
        )
        db.add(
            SkillReview(
                user_id=user_id,
                skill_id=skill_id,
                interval_days=1.0,
                reps=0,
                due_at=datetime.now(UTC) - timedelta(days=days_overdue),
            )
        )
        db.commit()


def test_adaptive_rejects_skill_ids(client):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)
    r = _start(
        client,
        headers,
        {"subject_id": subject_id, "mode": "adaptive", "skill_ids": [skills["pos_noun"]]},
    )
    assert r.status_code == 422
    assert _start(client, headers, {"subject_id": subject_id, "mode": "other"}).status_code == 422


def test_adaptive_session_is_created_and_stored_with_its_mode(client):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)

    r = _start(client, headers, {"subject_id": subject_id, "mode": "adaptive", "size": 10})

    assert r.status_code == 201
    body = r.json()
    assert body["session"]["mode"] == "adaptive"
    question_ids = [q["id"] for q in body["questions"]]
    assert len(question_ids) == body["session"]["total"] == 10
    assert len(set(question_ids)) == 10
    with TestSession() as db:
        assert db.get(PracticeSession, body["session"]["id"]).mode == "adaptive"

    # Người mới: gợi ý chính là bài của kỹ năng gốc đầu tiên, phiên bắt đầu bằng kỹ năng đó
    main = client.get("/recommendations", params={"subject_id": subject_id}, headers=headers).json()
    first_non_resume = next(i for i in main if i["reason_code"] != "RESUME")
    assert first_non_resume["skill_id"] == skills["pos_noun"]
    assert _skill_of_questions(question_ids)[0] == skills["pos_noun"]


def test_practice_mode_is_still_the_default(client):
    subject_id, skills = _seed_toeic()
    headers = _register_and_login(client)
    r = _start(
        client, headers, {"subject_id": subject_id, "skill_ids": [skills["pos_noun"]], "size": 3}
    )
    assert r.status_code == 201
    assert r.json()["session"]["mode"] == "practice"
    assert set(_skill_of_questions([q["id"] for q in r.json()["questions"]])) == {
        skills["pos_noun"]
    }


def test_due_review_skill_is_served_at_position_three(client):
    subject_id, skills = _seed_toeic()
    email = "learner@test.com"
    headers = _register_and_login(client, email=email)
    # Hai kỹ năng đến hạn: quá hạn lâu nhất thành kỹ năng chính, kỹ năng kia vào ô ôn
    _make_due_for_review(email, skills["pos_noun"], days_overdue=2)
    _make_due_for_review(email, skills["pos_adverb"], days_overdue=1)

    r = _start(client, headers, {"subject_id": subject_id, "mode": "adaptive", "size": 9})

    assert r.status_code == 201
    served = _skill_of_questions([q["id"] for q in r.json()["questions"]])
    assert served[0] == served[1] == skills["pos_noun"]
    assert served[2] == skills["pos_adverb"]


def test_full_session_when_every_skill_is_mastered(client):
    subject_id, skills = _seed_toeic()
    email = "learner@test.com"
    headers = _register_and_login(client, email=email)
    with TestSession() as db:
        user_id = db.scalar(select(User.id).where(User.email == email))
        for code, skill_id in skills.items():
            # pos_noun thấp nhất nên là kỹ năng ôn sớm chính; chưa kỹ năng nào đến hạn ôn
            p = 0.96 if code == "pos_noun" else 0.99
            db.add(
                SkillMastery(
                    user_id=user_id,
                    skill_id=skill_id,
                    p_mastery=p,
                    attempts_count=3,
                    correct_count=3,
                )
            )
        db.commit()
        bank = db.scalar(
            select(func.count())
            .select_from(Question)
            .where(Question.skill_id == skills["pos_noun"], Question.is_active.is_(True))
        )
    size = bank + 5

    r = _start(client, headers, {"subject_id": subject_id, "mode": "adaptive", "size": size})

    assert r.status_code == 201
    served = _skill_of_questions([q["id"] for q in r.json()["questions"]])
    # Ngân hàng một kỹ năng không đủ cả phiên: phần còn lại lấy từ kỹ năng đã thành thạo khác
    assert len(served) == size
    assert served[0] == skills["pos_noun"]
    assert len(set(served)) > 1


def test_new_adaptive_session_closes_the_open_one(client):
    subject_id, _ = _seed_toeic()
    headers = _register_and_login(client)
    first = _start(client, headers, {"subject_id": subject_id, "mode": "adaptive"}).json()
    second = _start(client, headers, {"subject_id": subject_id, "mode": "adaptive"}).json()

    with TestSession() as db:
        assert db.get(PracticeSession, first["session"]["id"]).finished_at is not None
        assert db.get(PracticeSession, second["session"]["id"]).finished_at is None


def test_subject_without_questions_returns_400(client):
    with TestSession() as db:
        empty = Subject(code="empty", name="Môn trống")
        db.add(empty)
        db.commit()
        subject_id = empty.id
    headers = _register_and_login(client)
    r = _start(client, headers, {"subject_id": subject_id, "mode": "adaptive"})
    assert r.status_code == 400
