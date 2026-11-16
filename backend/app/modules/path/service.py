"""Lộ trình học: đọc, ghi lịch ôn và gợi ý vào database; luật nằm ở review.py và policy.py."""

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.path import SkillReview
from app.modules.path import review


def update_review(
    db: Session,
    user_id: int,
    skill_id: int,
    p_after: float,
    is_correct: bool,
    now: datetime,
) -> None:
    """Apply one answer to the learner's review schedule for a skill.

    Runs inside the caller's transaction: only flushes, never commits. No extra lock is
    taken because the caller has already locked the matching skill_mastery row
    (bkt_service.apply_attempt), which serialises answers on the same user and skill.
    """
    row = db.scalar(
        select(SkillReview).where(SkillReview.user_id == user_id, SkillReview.skill_id == skill_id)
    )
    state = (
        review.ReviewState(
            interval_days=row.interval_days,
            due_at=row.due_at,
            reps=row.reps,
            last_reviewed_at=row.last_reviewed_at,
        )
        if row is not None
        else None
    )

    new_state = review.next_review(state, p_after, is_correct, now)

    if new_state is None:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(
            SkillReview(
                user_id=user_id,
                skill_id=skill_id,
                interval_days=new_state.interval_days,
                due_at=new_state.due_at,
                reps=new_state.reps,
                last_reviewed_at=new_state.last_reviewed_at,
            )
        )
    elif new_state != state:
        row.interval_days = new_state.interval_days
        row.due_at = new_state.due_at
        row.reps = new_state.reps
        row.last_reviewed_at = new_state.last_reviewed_at
    db.flush()
