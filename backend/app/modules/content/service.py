from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.activity import PracticeMode, PracticeSession
from app.models.content import Question, Skill, Subject, Unit
from app.modules.content.schemas import SkillOut, SubjectOut, UnitOut, UnitTestStatsOut

# Đạt kiểm tra chương khi đúng từ 80% số câu trở lên
UNIT_TEST_PASS_SCORE = 80.0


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
            unit_id=skill.unit_id,
            position=skill.position,
        )
        for skill, question_count in rows
    ]


def _score(correct: int, total: int) -> float:
    return round(100 * correct / total, 1) if total else 0.0


def list_units(db: Session, user_id: int, subject_id: int) -> list[UnitOut] | None:
    """Chương của môn theo thứ tự, kèm kết quả kiểm tra chương (chỉ tính bài đã nộp)."""
    if db.get(Subject, subject_id) is None:
        return None
    units = db.scalars(
        select(Unit).where(Unit.subject_id == subject_id).order_by(Unit.position)
    ).all()
    skills = db.execute(
        select(Skill.id, Skill.unit_id)
        .where(Skill.subject_id == subject_id, Skill.unit_id.is_not(None))
        .order_by(Skill.position, Skill.id)
    ).all()
    tests = db.scalars(
        select(PracticeSession)
        .where(
            PracticeSession.user_id == user_id,
            PracticeSession.subject_id == subject_id,
            PracticeSession.mode == PracticeMode.UNIT_TEST,
            PracticeSession.finished_at.is_not(None),
        )
        .order_by(PracticeSession.finished_at.desc())
    ).all()
    by_unit: dict[int, list[PracticeSession]] = {}
    for t in tests:
        if t.unit_id is not None:
            by_unit.setdefault(t.unit_id, []).append(t)

    out: list[UnitOut] = []
    for unit in units:
        stats = None
        done = by_unit.get(unit.id, [])
        if done:
            last = done[0]
            best = max(done, key=lambda t: (_score(t.correct, t.total), t.correct))
            best_score = _score(best.correct, best.total)
            stats = UnitTestStatsOut(
                attempts=len(done),
                best_correct=best.correct,
                best_total=best.total,
                best_score=best_score,
                last_correct=last.correct,
                last_total=last.total,
                last_finished_at=last.finished_at.isoformat(),
                passed=best_score >= UNIT_TEST_PASS_SCORE,
            )
        out.append(
            UnitOut(
                id=unit.id,
                code=unit.code,
                title=unit.title,
                short_title=unit.short_title,
                position=unit.position,
                skill_ids=[sid for sid, uid in skills if uid == unit.id],
                test=stats,
            )
        )
    return out
