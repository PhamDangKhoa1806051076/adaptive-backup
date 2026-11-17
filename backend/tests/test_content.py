from sqlalchemy import func, select

from app.models.content import Question, QuestionOption, Skill, Subject
from scripts.seed_toeic import seed
from tests.conftest import TestSession


def _register_and_login(
    client,
    email="learner@test.com",
    password="matkhau123",
    full_name="Hoc Vien",
):
    r = client.post(
        "/auth/register",
        json={"email": email, "password": password, "full_name": full_name},
    )
    assert r.status_code == 201
    tok = client.post("/auth/login", data={"username": email, "password": password})
    assert tok.status_code == 200
    return {"Authorization": f"Bearer {tok.json()['access_token']}"}


def _seed_toeic():
    with TestSession() as db:
        seed(db)
        db.commit()


def test_content_endpoints_require_auth(client):
    assert client.get("/subjects").status_code == 401
    assert client.get("/subjects/1/skills").status_code == 401
    assert (
        client.get("/subjects", headers={"Authorization": "Bearer invalid-token"}).status_code
        == 401
    )


def test_list_subjects_empty(client):
    headers = _register_and_login(client)
    r = client.get("/subjects", headers=headers)
    assert r.status_code == 200
    assert r.json() == []


def test_list_subjects_with_counts_excludes_inactive_questions(client):
    _seed_toeic()
    with TestSession() as db:
        toeic = db.scalar(select(Subject).where(Subject.code == "toeic"))
        first_q = db.scalars(
            select(Question).join(Skill).where(Skill.subject_id == toeic.id)
        ).first()
        first_q.is_active = False
        db.flush()
        active_count = db.scalar(
            select(func.count())
            .select_from(Question)
            .join(Skill)
            .where(Skill.subject_id == toeic.id, Question.is_active.is_(True))
        )

        empty_subj = Subject(code="math", name="Toán", description=None)
        db.add(empty_subj)
        db.commit()

    headers = _register_and_login(client)
    r = client.get("/subjects", headers=headers)
    assert r.status_code == 200
    subjects = r.json()
    assert len(subjects) == 2

    assert subjects[0]["code"] == "toeic"
    assert subjects[0]["skill_count"] == 10
    assert subjects[0]["question_count"] == active_count

    assert subjects[1]["code"] == "math"
    assert subjects[1]["skill_count"] == 0
    assert subjects[1]["question_count"] == 0


def test_list_subject_skills_ok_and_hides_bkt_params(client):
    _seed_toeic()
    with TestSession() as db:
        toeic = db.scalar(select(Subject).where(Subject.code == "toeic"))
        toeic_id = toeic.id
        # Deactivate all questions of one skill to verify it still shows with count 0
        noun_skill = db.scalar(
            select(Skill).where(Skill.subject_id == toeic_id, Skill.code == "pos_noun")
        )
        for q in db.scalars(select(Question).where(Question.skill_id == noun_skill.id)):
            q.is_active = False
        db.commit()

    headers = _register_and_login(client)
    r = client.get(f"/subjects/{toeic_id}/skills", headers=headers)
    assert r.status_code == 200
    skills = r.json()
    assert len(skills) == 10
    assert skills[0]["code"] == "pos_noun"
    assert skills[0]["question_count"] == 0
    assert skills[1]["question_count"] >= 5

    for item in skills:
        assert item["subject_id"] == toeic_id
        for hidden_field in ("p_init", "p_learn", "p_guess", "p_slip"):
            assert hidden_field not in item


def test_list_subject_skills_not_found(client):
    headers = _register_and_login(client)
    r = client.get("/subjects/99999/skills", headers=headers)
    assert r.status_code == 404


def test_list_subjects_ignores_empty_subject_with_only_inactive_question(client):
    with TestSession() as db:
        subj = Subject(code="cs", name="CS", description="CS basics")
        db.add(subj)
        db.flush()
        skill = Skill(subject_id=subj.id, code="algo", name="Algorithms")
        db.add(skill)
        db.flush()
        q = Question(
            code="cs_1",
            skill_id=skill.id,
            content="Test?",
            difficulty=1,
            explanation="Because.",
            is_active=False,
        )
        q.options = [
            QuestionOption(label="A", content="1", is_correct=True),
            QuestionOption(label="B", content="2", is_correct=False),
            QuestionOption(label="C", content="3", is_correct=False),
            QuestionOption(label="D", content="4", is_correct=False),
        ]
        db.add(q)
        db.commit()
        subj_id = subj.id

    headers = _register_and_login(client)
    r_subj = client.get("/subjects", headers=headers)
    assert r_subj.status_code == 200
    assert r_subj.json()[0]["skill_count"] == 1
    assert r_subj.json()[0]["question_count"] == 0

    r_skills = client.get(f"/subjects/{subj_id}/skills", headers=headers)
    assert r_skills.status_code == 200
    assert r_skills.json()[0]["question_count"] == 0
