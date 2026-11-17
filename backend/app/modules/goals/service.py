"""Mục tiêu, kiểm tra đầu vào và kế hoạch theo mục tiêu.

Kế hoạch dùng chính mô hình BKT của hệ thống: mô phỏng kỳ vọng số lượt luyện cần để trung bình
P(đúng) các kỹ năng đạt mục tiêu, nhân với thời gian trung vị mỗi câu của người học.
"""

import math
import statistics
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.activity import Attempt, PracticeMode, PracticeSession
from app.models.content import Skill, Subject
from app.models.goal import LearnerGoal
from app.models.mastery import SkillMastery
from app.modules.analytics import metrics
from app.modules.analytics import service as analytics_service
from app.modules.bkt import engine
from app.modules.goals.schemas import GoalIn, GoalOut, GoalStateOut, PlacementOut, PlanOut

# Thời gian mỗi câu khi người học chưa có đủ dữ liệu (giây)
DEFAULT_SECONDS_PER_QUESTION = 40
MAX_SIMULATED_ATTEMPTS = 3000
MOCK_SIZE = 20


class NotFoundError(Exception):
    """Subject does not exist."""


def _subject_or_404(db: Session, subject_id: int) -> Subject:
    subject = db.get(Subject, subject_id)
    if subject is None:
        raise NotFoundError("Không tìm thấy môn học")
    return subject


def get_state(db: Session, user_id: int, subject_id: int) -> GoalStateOut:
    _subject_or_404(db, subject_id)
    goal = db.scalar(
        select(LearnerGoal).where(
            LearnerGoal.user_id == user_id, LearnerGoal.subject_id == subject_id
        )
    )
    placement = db.scalar(
        select(PracticeSession)
        .where(
            PracticeSession.user_id == user_id,
            PracticeSession.subject_id == subject_id,
            PracticeSession.mode == PracticeMode.PLACEMENT,
        )
        .order_by(PracticeSession.started_at.desc())
        .limit(1)
    )
    return GoalStateOut(
        goal=GoalOut.model_validate(goal) if goal else None,
        placement=PlacementOut(
            session_id=placement.id,
            finished_at=placement.finished_at,
            correct=placement.correct,
            total=placement.total,
        )
        if placement
        else None,
    )


def set_goal(db: Session, user_id: int, subject_id: int, data: GoalIn) -> GoalOut:
    _subject_or_404(db, subject_id)
    goal = db.scalar(
        select(LearnerGoal).where(
            LearnerGoal.user_id == user_id, LearnerGoal.subject_id == subject_id
        )
    )
    if goal is None:
        goal = LearnerGoal(user_id=user_id, subject_id=subject_id, **data.model_dump())
        db.add(goal)
    else:
        for key, value in data.model_dump().items():
            setattr(goal, key, value)
    db.commit()
    db.refresh(goal)
    return GoalOut.model_validate(goal)


def _expected_step(p: float, skill: Skill) -> float:
    """p(L) kỳ vọng sau một lượt luyện (lấy kỳ vọng theo xác suất trả lời đúng)."""
    pc = engine.predict_correct(p, skill.p_guess, skill.p_slip)
    up = engine.update(p, True, skill.p_learn, skill.p_guess, skill.p_slip)
    down = engine.update(p, False, skill.p_learn, skill.p_guess, skill.p_slip)
    return pc * up + (1 - pc) * down


def simulate_questions_needed(
    skills: list[Skill], p_by_skill: dict[int, float], target: float
) -> tuple[int, bool]:
    """Số lượt luyện kỳ vọng để trung bình P(đúng) đạt target; luyện kỹ năng yếu nhất trước.

    Trả về (số lượt, có đạt được không). P(đúng) tối đa của một kỹ năng là 1 - p_slip.
    """
    if not skills:
        return 0, False
    p = {s.id: p_by_skill.get(s.id, s.p_init) for s in skills}

    def pred(s: Skill) -> float:
        return engine.predict_correct(p[s.id], s.p_guess, s.p_slip)

    ceiling = sum(1 - s.p_slip for s in skills) / len(skills)
    if target > ceiling + 1e-9:
        return 0, False
    n = 0
    while sum(pred(s) for s in skills) / len(skills) < target:
        if n >= MAX_SIMULATED_ATTEMPTS:
            return n, False
        weakest = min(skills, key=lambda s: pred(s) - (1 - s.p_slip))
        p[weakest.id] = _expected_step(p[weakest.id], weakest)
        n += 1
    return n, True


def _seconds_per_question(db: Session, user_id: int, subject_id: int) -> int:
    times = db.scalars(
        select(Attempt.time_spent_ms)
        .join(Skill, Skill.id == Attempt.skill_id)
        .where(
            Attempt.user_id == user_id,
            Skill.subject_id == subject_id,
            Attempt.is_rapid_guess.is_(False),
            Attempt.selected_option_id.is_not(None),
        )
        .order_by(Attempt.answered_at.desc())
        .limit(100)
    ).all()
    if len(times) < 10:
        return DEFAULT_SECONDS_PER_QUESTION
    # Cộng thêm thời gian đọc giải thích sau mỗi câu
    return max(15, min(120, round(statistics.median(times) / 1000) + 10))


def get_plan(db: Session, user_id: int, subject_id: int, now: datetime | None = None) -> PlanOut:
    now = now or datetime.now(UTC)
    _subject_or_404(db, subject_id)
    skills = list(db.scalars(select(Skill).where(Skill.subject_id == subject_id)))
    p_by_skill = dict(
        db.execute(
            select(SkillMastery.skill_id, SkillMastery.p_mastery)
            .join(Skill, Skill.id == SkillMastery.skill_id)
            .where(SkillMastery.user_id == user_id, Skill.subject_id == subject_id)
        ).all()
    )
    preds = [
        engine.predict_correct(p_by_skill.get(s.id, s.p_init), s.p_guess, s.p_slip) for s in skills
    ]
    current = sum(preds) / len(preds) if preds else 0.0
    mock_mean = current * MOCK_SIZE
    mock_sd = math.sqrt(sum(pc * (1 - pc) for pc in preds) / len(preds) * MOCK_SIZE) if preds else 0

    summary = analytics_service.get_summary(db, user_id, subject_id, now)
    minutes_today = summary.daily[-1].minutes if summary.daily else 0
    spq = _seconds_per_question(db, user_id, subject_id)

    goal = db.scalar(
        select(LearnerGoal).where(
            LearnerGoal.user_id == user_id, LearnerGoal.subject_id == subject_id
        )
    )
    base = {
        "subject_id": subject_id,
        "current_percent": round(100 * current, 1),
        "minutes_today": minutes_today,
        "seconds_per_question": spq,
        "mock_expected_correct": round(mock_mean, 1),
        "mock_expected_sd": round(mock_sd, 1),
        "mock_size": MOCK_SIZE,
    }
    if goal is None:
        return PlanOut(
            status="no_goal",
            target_percent=None,
            exam_date=None,
            days_left=None,
            daily_minutes=None,
            questions_needed=0,
            minutes_needed=0,
            minutes_needed_per_day=None,
            **base,
        )

    needed, reachable = simulate_questions_needed(skills, p_by_skill, goal.target_percent / 100)
    minutes_needed = math.ceil(needed * spq / 60)
    today = metrics.local_day(now, analytics_service.local_tz())
    days_left = (goal.exam_date - today).days if goal.exam_date else None
    per_day = math.ceil(minutes_needed / max(1, days_left)) if days_left is not None else None
    if not reachable:
        status = "unreachable"
    elif needed == 0:
        status = "done"
    elif per_day is None:
        status = "no_date"
    elif days_left is not None and days_left <= 0:
        status = "behind"
    else:
        status = "on_track" if per_day <= goal.daily_minutes else "behind"
    return PlanOut(
        status=status,
        target_percent=goal.target_percent,
        exam_date=goal.exam_date,
        days_left=days_left,
        daily_minutes=goal.daily_minutes,
        questions_needed=needed,
        minutes_needed=minutes_needed,
        minutes_needed_per_day=per_day,
        **base,
    )
