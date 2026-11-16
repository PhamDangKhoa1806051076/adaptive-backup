"""Lịch ôn ngắt quãng theo kỹ năng (SM-2 rút gọn).

Module thuần Python: không phụ thuộc SQLAlchemy, database hay FastAPI, không tự lấy giờ hệ thống.
Khoảng cách ôn giãn dần 1 → 2,5 → 6,25 ngày khi ôn đúng, về lại 1 ngày khi ôn sai.
"""

from dataclasses import dataclass, replace
from datetime import datetime, timedelta

from app.modules.bkt.engine import MASTERY_THRESHOLD


@dataclass(frozen=True)
class ReviewState:
    interval_days: float
    due_at: datetime
    reps: int
    last_reviewed_at: datetime | None


@dataclass(frozen=True)
class ReviewConfig:
    first_interval_days: float = 1.0
    multiplier: float = 2.5
    mastery_threshold: float = MASTERY_THRESHOLD


DEFAULT_REVIEW_CONFIG = ReviewConfig()


def next_review(
    state: ReviewState | None,
    p_after: float,
    is_correct: bool,
    now: datetime,
    cfg: ReviewConfig = DEFAULT_REVIEW_CONFIG,
) -> ReviewState | None:
    """Return the review schedule of a skill after one answer, or None when it has none.

    Rules are checked in order and the first match wins:
    1. p_after below the mastery threshold: no schedule (an existing one is dropped).
    2. No schedule yet: start one, due after the first interval.
    3. Due and correct: interval × multiplier, reps + 1.
    4. Due and wrong: back to the first interval, reps reset.
    5. Not due yet: unchanged.

    Rule 2 does not require p to have just crossed the threshold, so skills mastered
    before this feature existed get a schedule on their next answer.
    """
    if p_after < cfg.mastery_threshold:
        return None

    if state is None:
        return ReviewState(
            interval_days=cfg.first_interval_days,
            due_at=now + timedelta(days=cfg.first_interval_days),
            reps=0,
            last_reviewed_at=None,
        )

    if state.due_at > now:
        return state

    if is_correct:
        interval = state.interval_days * cfg.multiplier
        reps = state.reps + 1
    else:
        interval = cfg.first_interval_days
        reps = 0
    return replace(
        state,
        interval_days=interval,
        due_at=now + timedelta(days=interval),
        reps=reps,
        last_reviewed_at=now,
    )
