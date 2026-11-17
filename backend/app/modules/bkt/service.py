from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.content import Skill, Subject
from app.models.mastery import SkillMastery
from app.modules.bkt import engine
from app.modules.bkt.schemas import SkillMasteryOut


class SubjectNotFoundError(Exception):
    """Requested subject does not exist."""


@dataclass(frozen=True)
class MasteryUpdate:
    """p(L) trước, sau và xác suất dự đoán đúng khi cập nhật một lượt trả lời."""

    before: float
    after: float
    predicted: float


def apply_attempt(
    db: Session,
    user_id: int,
    skill: Skill,
    is_correct: bool,
    *,
    learn: bool = True,
) -> MasteryUpdate:
    """Update a learner's BKT mastery for a skill within the caller's transaction.

    Does not commit; the caller commits the attempt and the mastery together.
    learn=False (kiểm tra đầu vào) chỉ cập nhật theo bằng chứng, không cộng p_learn.
    """
    # Tạo dòng nếu chưa có. ON CONFLICT DO NOTHING tránh lỗi unique khi hai request đầu tiên
    # của cùng người học + kỹ năng chạy song song (vd hai tab, hai phiên khác nhau).
    db.execute(
        insert(SkillMastery)
        .values(user_id=user_id, skill_id=skill.id, p_mastery=skill.p_init)
        .on_conflict_do_nothing(constraint="uq_skill_mastery_user_id_skill_id")
    )
    # Khoá dòng để các cập nhật cùng kỹ năng chạy tuần tự, không ghi đè lẫn nhau.
    row = db.scalars(
        select(SkillMastery)
        .where(SkillMastery.user_id == user_id, SkillMastery.skill_id == skill.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()

    before = row.p_mastery
    predicted = engine.predict_correct(before, skill.p_guess, skill.p_slip)
    row.p_mastery = engine.update(
        p=before,
        correct=is_correct,
        p_learn=skill.p_learn if learn else 0.0,
        p_guess=skill.p_guess,
        p_slip=skill.p_slip,
    )
    row.attempts_count += 1
    if is_correct:
        row.correct_count += 1
    db.flush()
    return MasteryUpdate(before=before, after=row.p_mastery, predicted=predicted)


def peek_attempt(db: Session, user_id: int, skill: Skill) -> MasteryUpdate:
    """Năng lực hiện tại, không cập nhật: dùng cho lượt đoán mò (before = after)."""
    p = db.scalar(
        select(SkillMastery.p_mastery).where(
            SkillMastery.user_id == user_id, SkillMastery.skill_id == skill.id
        )
    )
    p = skill.p_init if p is None else p
    return MasteryUpdate(
        before=p, after=p, predicted=engine.predict_correct(p, skill.p_guess, skill.p_slip)
    )


def list_subject_mastery(
    db: Session,
    user_id: int,
    subject_id: int,
) -> list[SkillMasteryOut]:
    """Return BKT mastery and predicted accuracy for every skill in a subject."""
    if db.get(Subject, subject_id) is None:
        raise SubjectNotFoundError("Không tìm thấy môn học")

    stmt = (
        select(Skill, SkillMastery)
        .outerjoin(
            SkillMastery,
            (SkillMastery.skill_id == Skill.id) & (SkillMastery.user_id == user_id),
        )
        .where(Skill.subject_id == subject_id)
        .order_by(Skill.id)
    )
    rows = db.execute(stmt).all()

    results: list[SkillMasteryOut] = []
    for skill, row in rows:
        if row is None or row.attempts_count == 0:
            p_mastery = skill.p_init
            attempts_count = 0
        else:
            p_mastery = row.p_mastery
            attempts_count = row.attempts_count

        results.append(
            SkillMasteryOut(
                skill_id=skill.id,
                skill_name=skill.name,
                p_mastery=p_mastery,
                predicted_correct=engine.predict_correct(p_mastery, skill.p_guess, skill.p_slip),
                attempts_count=attempts_count,
                status=engine.status(p_mastery, attempts_count),
            )
        )
    return results
