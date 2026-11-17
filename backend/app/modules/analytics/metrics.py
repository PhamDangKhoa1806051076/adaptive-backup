"""Chỉ số học tập theo khoảng ngày. Module thuần: nhận dữ liệu đã đọc sẵn, không truy cập DB."""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from statistics import median
from zoneinfo import ZoneInfo

# Một lượt tính tối đa ngần này thời gian học (bỏ tab mở quên đóng)
MAX_ATTEMPT_MS = 120_000


@dataclass(frozen=True)
class AttemptRow:
    answered_at: datetime
    is_correct: bool
    answered: bool  # có chọn đáp án (không phải bỏ qua)
    time_spent_ms: int
    is_rapid_guess: bool


@dataclass(frozen=True)
class PeriodMetrics:
    active_days: int
    minutes: int
    questions: int
    accuracy: float | None  # trên các câu có chọn đáp án
    median_time_ms: int | None  # trên các câu có chọn đáp án, không tính đoán mò
    rapid_guess_rate: float | None
    sessions: int
    abandoned_sessions: int
    recommendations_shown: int
    recommendations_accepted: int


def local_day(moment: datetime, tz: ZoneInfo) -> date:
    return moment.astimezone(tz).date()


def study_ms(row: AttemptRow) -> int:
    return min(max(row.time_spent_ms, 0), MAX_ATTEMPT_MS)


def period_metrics(
    attempts: Sequence[AttemptRow],
    tz: ZoneInfo,
    sessions: int = 0,
    abandoned_sessions: int = 0,
    recommendations_shown: int = 0,
    recommendations_accepted: int = 0,
) -> PeriodMetrics:
    answered = [a for a in attempts if a.answered]
    normal = [a.time_spent_ms for a in answered if not a.is_rapid_guess]
    return PeriodMetrics(
        active_days=len({local_day(a.answered_at, tz) for a in attempts}),
        minutes=round(sum(study_ms(a) for a in attempts) / 60_000),
        questions=len(attempts),
        accuracy=(sum(a.is_correct for a in answered) / len(answered)) if answered else None,
        median_time_ms=round(median(normal)) if normal else None,
        rapid_guess_rate=(
            sum(a.is_rapid_guess for a in answered) / len(answered) if answered else None
        ),
        sessions=sessions,
        abandoned_sessions=abandoned_sessions,
        recommendations_shown=recommendations_shown,
        recommendations_accepted=recommendations_accepted,
    )


def daily_minutes(
    attempts: Iterable[AttemptRow], first_day: date, days: int, tz: ZoneInfo
) -> list[tuple[date, int]]:
    """Số phút học mỗi ngày từ first_day, đủ `days` ngày (ngày không học là 0)."""
    totals = {first_day + timedelta(days=i): 0 for i in range(days)}
    for a in attempts:
        day = local_day(a.answered_at, tz)
        if day in totals:
            totals[day] += study_ms(a)
    return [(day, round(ms / 60_000)) for day, ms in totals.items()]
