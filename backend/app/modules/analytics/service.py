"""Phân tích hành vi: đọc database, gọi các hàm thuần ở flags.py và metrics.py."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import Attempt, PracticeMode, PracticeSession
from app.models.content import Question, Skill, Subject
from app.models.path import Recommendation, SkillReview
from app.modules.analytics import flags, metrics
from app.modules.analytics.schemas import (
    AnalyticsSummaryOut,
    BehaviorFlagsOut,
    DailyMinutesOut,
    PeriodMetricsOut,
    SkillRefOut,
)

# Số lượt gần nhất trong môn dùng để tìm kỹ năng làm quá nhanh
RECENT_ATTEMPTS_LIMIT = 50


class NotFoundError(Exception):
    """Subject does not exist."""


def behavior_config() -> flags.BehaviorConfig:
    return flags.BehaviorConfig(
        rapid_min_ms=settings.RAPID_MIN_MS,
        rapid_fraction=settings.RAPID_FRACTION,
        rapid_min_samples=settings.RAPID_MIN_SAMPLES,
        rapid_default_single_ms=settings.RAPID_DEFAULT_SINGLE_MS,
        rapid_default_passage_ms=settings.RAPID_DEFAULT_PASSAGE_MS,
        rushing_window=settings.RUSHING_WINDOW,
        rushing_min_rate=settings.RUSHING_MIN_RATE,
        abandon_idle_minutes=settings.ABANDON_IDLE_MINUTES,
        abandon_lookback=settings.ABANDON_LOOKBACK,
        abandon_min_count=settings.ABANDON_MIN_COUNT,
        abandon_short_size=settings.ABANDON_SHORT_SIZE,
        cram_window_days=settings.CRAM_WINDOW_DAYS,
        cram_min_attempts=settings.CRAM_MIN_ATTEMPTS,
        cram_min_share=settings.CRAM_MIN_SHARE,
        cram_max_active_days=settings.CRAM_MAX_ACTIVE_DAYS,
        overdue_grace_days=settings.OVERDUE_GRACE_DAYS,
        overdue_block_count=settings.OVERDUE_BLOCK_COUNT,
    )


def local_tz() -> ZoneInfo:
    return ZoneInfo(settings.APP_TIMEZONE)


# --- Đoán mò ---


def rapid_threshold_for(db: Session, question: Question) -> int:
    """Ngưỡng đoán mò của câu, từ thời gian trung vị các lượt bình thường của mọi người học."""
    median_ms, samples = db.execute(
        select(
            func.percentile_cont(0.5).within_group(Attempt.time_spent_ms),
            func.count(Attempt.id),
        ).where(
            Attempt.question_id == question.id,
            Attempt.selected_option_id.is_not(None),
            Attempt.is_rapid_guess.is_(False),
        )
    ).one()
    return flags.rapid_threshold_ms(
        median_ms, samples, question.passage_id is not None, behavior_config()
    )


def recent_rapid_flags(
    db: Session, user_id: int, subject_id: int, limit: int = RECENT_ATTEMPTS_LIMIT
) -> list[tuple[int, bool]]:
    """(skill_id, is_rapid_guess) của các lượt gần nhất trong môn, mới trước."""
    rows = db.execute(
        select(Attempt.skill_id, Attempt.is_rapid_guess)
        .join(Skill, Skill.id == Attempt.skill_id)
        .where(Attempt.user_id == user_id, Skill.subject_id == subject_id)
        .order_by(Attempt.answered_at.desc(), Attempt.id.desc())
        .limit(limit)
    ).all()
    return [(skill_id, rapid) for skill_id, rapid in rows]


# --- Bỏ dở phiên ---


def _session_rows(db: Session, user_id: int, subject_id: int, *conditions):
    """Phiên của người học trong môn kèm số câu đã trả lời và giờ trả lời cuối, mới trước."""
    answered = (
        select(func.count(Attempt.id))
        .where(Attempt.session_id == PracticeSession.id)
        .scalar_subquery()
    )
    last_answer = (
        select(func.max(Attempt.answered_at))
        .where(Attempt.session_id == PracticeSession.id)
        .scalar_subquery()
    )
    return db.execute(
        select(
            PracticeSession.total,
            PracticeSession.started_at,
            PracticeSession.finished_at,
            answered,
            last_answer,
        )
        .where(
            PracticeSession.user_id == user_id,
            PracticeSession.subject_id == subject_id,
            *conditions,
        )
        .order_by(PracticeSession.started_at.desc(), PracticeSession.id.desc())
    ).all()


def _abandoned(row, now: datetime, cfg: flags.BehaviorConfig, closing: bool = False) -> bool:
    total, started_at, finished_at, answered, last_answer = row
    if closing and finished_at is None:
        finished_at = now  # phiên đang mở sắp bị đóng vì người học mở phiên mới
    return flags.is_abandoned(answered, total, finished_at, last_answer or started_at, now, cfg)


def should_shorten_adaptive(
    db: Session, user_id: int, subject_id: int, now: datetime, closing_open: bool = False
) -> bool:
    """Hay bỏ dở phiên luyện thông minh: phiên kế tiếp nên ngắn lại.

    closing_open=True khi gọi lúc tạo phiên mới: phiên đang mở sẽ bị đóng nên tính như đã đóng.
    """
    cfg = behavior_config()
    rows = _session_rows(db, user_id, subject_id, PracticeSession.mode == PracticeMode.ADAPTIVE)
    recent = [_abandoned(r, now, cfg, closing_open) for r in rows[: cfg.abandon_lookback]]
    return flags.should_shorten_session(recent, cfg)


# --- Tổng hợp cho trang Tiến độ ---


def _attempt_rows(
    db: Session, user_id: int, subject_id: int, since: datetime
) -> list[metrics.AttemptRow]:
    rows = db.execute(
        select(
            Attempt.answered_at,
            Attempt.is_correct,
            Attempt.selected_option_id.is_not(None),
            Attempt.time_spent_ms,
            Attempt.is_rapid_guess,
        )
        .join(Skill, Skill.id == Attempt.skill_id)
        .where(
            Attempt.user_id == user_id,
            Skill.subject_id == subject_id,
            Attempt.answered_at >= since,
        )
        .order_by(Attempt.answered_at)
    ).all()
    return [metrics.AttemptRow(*row) for row in rows]


def _period(
    attempts: list[metrics.AttemptRow],
    sessions: list,
    recs: list[tuple[datetime, datetime | None]],
    start: datetime,
    end: datetime,
    now: datetime,
    tz: ZoneInfo,
    cfg: flags.BehaviorConfig,
) -> PeriodMetricsOut:
    in_attempts = [a for a in attempts if start <= a.answered_at < end]
    in_sessions = [s for s in sessions if start <= s[1] < end]
    in_recs = [r for r in recs if start <= r[0] < end]
    result = metrics.period_metrics(
        in_attempts,
        tz,
        sessions=len(in_sessions),
        abandoned_sessions=sum(_abandoned(s, now, cfg) for s in in_sessions),
        recommendations_shown=len(in_recs),
        recommendations_accepted=sum(1 for r in in_recs if r[1] is not None),
    )
    return PeriodMetricsOut.model_validate(result, from_attributes=True)


def get_summary(
    db: Session, user_id: int, subject_id: int, now: datetime | None = None
) -> AnalyticsSummaryOut:
    now = now or datetime.now(UTC)
    if db.get(Subject, subject_id) is None:
        raise NotFoundError("Không tìm thấy môn học")
    cfg, tz = behavior_config(), local_tz()

    # Mốc tuần theo ngày địa phương: tuần này = 7 ngày tính cả hôm nay
    today = metrics.local_day(now, tz)
    first_day = today - timedelta(days=13)
    start_prev = datetime.combine(first_day, datetime.min.time(), tz)
    start_this = start_prev + timedelta(days=7)
    end = start_this + timedelta(days=7)

    window_start = min(start_prev, now - timedelta(days=cfg.cram_window_days))
    attempts = _attempt_rows(db, user_id, subject_id, window_start)
    sessions = _session_rows(db, user_id, subject_id, PracticeSession.started_at >= start_prev)
    recs = db.execute(
        select(Recommendation.created_at, Recommendation.accepted_at).where(
            Recommendation.user_id == user_id,
            Recommendation.subject_id == subject_id,
            Recommendation.rank == 0,
            Recommendation.created_at >= start_prev,
        )
    ).all()

    # Cờ
    rushing = flags.rushing_skill_ids(recent_rapid_flags(db, user_id, subject_id), cfg)
    skill_names = (
        dict(db.execute(select(Skill.id, Skill.name).where(Skill.id.in_(rushing))).all())
        if rushing
        else {}
    )
    due_ats = db.scalars(
        select(SkillReview.due_at)
        .join(Skill, Skill.id == SkillReview.skill_id)
        .where(SkillReview.user_id == user_id, Skill.subject_id == subject_id)
    ).all()
    cram_since = now - timedelta(days=cfg.cram_window_days)
    # Mới bắt đầu học (lượt đầu tiên chưa quá nửa cửa sổ) thì chưa đủ dữ liệu để nói là học dồn
    first_attempt = db.scalar(
        select(func.min(Attempt.answered_at))
        .join(Skill, Skill.id == Attempt.skill_id)
        .where(Attempt.user_id == user_id, Skill.subject_id == subject_id)
    )
    enough_history = first_attempt is not None and first_attempt <= now - timedelta(
        days=cfg.cram_window_days // 2
    )
    cram_days = [
        metrics.local_day(a.answered_at, tz) for a in attempts if a.answered_at >= cram_since
    ]

    return AnalyticsSummaryOut(
        subject_id=subject_id,
        this_week=_period(attempts, sessions, recs, start_this, end, now, tz, cfg),
        last_week=_period(attempts, sessions, recs, start_prev, start_this, now, tz, cfg),
        daily=[
            DailyMinutesOut(day=day, minutes=minutes)
            for day, minutes in metrics.daily_minutes(attempts, first_day, 14, tz)
        ],
        flags=BehaviorFlagsOut(
            rushing_skills=[
                SkillRefOut(skill_id=sid, skill_name=skill_names[sid]) for sid in sorted(rushing)
            ],
            short_sessions=should_shorten_adaptive(db, user_id, subject_id, now),
            cramming=enough_history and flags.is_cramming(cram_days, cfg),
            overdue_reviews=flags.overdue_count(due_ats, now, cfg),
            review_first=flags.review_first(due_ats, now, cfg),
        ),
    )
