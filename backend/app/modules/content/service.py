from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.content import Question, Skill, Subject
from app.modules.content.schemas import SkillOut, SubjectOut


def list_subjects(db: Session) -> list[SubjectOut]:
    """Return all subjects ordered by id with skill and active question counts."""
    skill_counts = (
        select(Skill.subject_id, func.count(Skill.id).label("skill_count"))
        .group_by(Skill.subject_id)
        .subquery()
    )
    question_counts = (
        select(Skill.subject_id, func.count(Question.id).label("question_count"))
        .join(Question, (Question.skill_id == Skill.id) & Question.is_active.is_(True))
        .group_by(Skill.subject_id)
        .subquery()
    )
    stmt = (
        select(
            Subject,
            func.coalesce(skill_counts.c.skill_count, 0),
            func.coalesce(question_counts.c.question_count, 0),
        )
        .outerjoin(skill_counts, skill_counts.c.subject_id == Subject.id)
        .outerjoin(question_counts, question_counts.c.subject_id == Subject.id)
        .order_by(Subject.id)
    )
    rows = db.execute(stmt).all()
    return [
        SubjectOut(
            id=subject.id,
            code=subject.code,
            name=subject.name,
            description=subject.description,
            skill_count=skill_count,
            question_count=question_count,
        )
        for subject, skill_count, question_count in rows
    ]


def list_subject_skills(db: Session, subject_id: int) -> list[SkillOut] | None:
    """Return skills for a subject ordered by id, or None if the subject does not exist."""
    if db.get(Subject, subject_id) is None:
        return None

    stmt = (
        select(Skill, func.count(Question.id).label("question_count"))
        .outerjoin(Question, (Question.skill_id == Skill.id) & Question.is_active.is_(True))
        .where(Skill.subject_id == subject_id)
        .group_by(Skill.id)
        .order_by(Skill.id)
    )
    rows = db.execute(stmt).all()
    return [
        SkillOut(
            id=skill.id,
            subject_id=skill.subject_id,
            code=skill.code,
            name=skill.name,
            description=skill.description,
            question_count=question_count,
        )
        for skill, question_count in rows
    ]
