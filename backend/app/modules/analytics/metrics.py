"""Chỉ số phân tích hành vi học tập và dự báo mức độ sẵn sàng.

Module thuần Python: không phụ thuộc SQLAlchemy, database hay FastAPI, nhận `now` từ ngoài.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

RAPID_GUESS_THRESHOLD_MS = 4000
ACTIVITY_WINDOW_DAYS = 7

ReadinessLevel = Literal["starting", "building", "ready", "mastered"]


@dataclass(frozen=True)
class AttemptSample:
    skill_id: int
    is_correct: bool
    is_skipped: bool
    time_spent_ms: int
    answered_at: datetime


@dataclass(frozen=True)
class LessonSample:
    lesson_id: int
    skill_id: int
    watched_sec: int
    first_opened_at: datetime | None
    completed_at: datetime | None


@dataclass(frozen=True)
class DailyActivity:
    date: date
    attempts_count: int
    correct_count: int
    study_time_sec: int
    lessons_completed: int


@dataclass(frozen=True)
class BehaviorMetrics:
    total_study_time_sec: int
    practice_time_sec: int
    video_watch_time_sec: int
    total_attempts: int
    total_correct: int
    overall_accuracy: float
    avg_time_spent_ms: int
    rapid_guess_count: int
    rapid_guess_rate: float
    skip_count: int
    skip_rate: float
    lessons_opened_count: int
    lessons_completed_count: int
    total_lessons_count: int
    lesson_completion_rate: float
    theory_first_rate: float
    recommendation_acceptance_rate: float
    active_days_count: int
    current_streak_days: int
    video_play_count: int
    video_pause_count: int
    video_seek_count: int
    daily_activity: tuple[DailyActivity, ...]


@dataclass(frozen=True)
class ReadinessForecast:
    readiness_score: int
    readiness_level: ReadinessLevel
    estimated_accuracy: float
    mastered_skills: int
    learning_skills: int
    not_started_skills: int
    total_skills: int


def is_rapid_guess(attempt: AttemptSample, threshold_ms: int = RAPID_GUESS_THRESHOLD_MS) -> bool:
    """Trả lời sai (không phải bỏ qua) trong thời gian quá ngắn."""
    return (
        not attempt.is_skipped and not attempt.is_correct and attempt.time_spent_ms < threshold_ms
    )


def compute_streak(active_dates: set[date], today: date) -> int:
    """Tính chuỗi ngày hoạt động liên tiếp tính đến hôm nay hoặc hôm qua."""
    if not active_dates:
        return 0
    cursor = today if today in active_dates else (today - timedelta(days=1))
    if cursor not in active_dates:
        return 0
    streak = 0
    while cursor in active_dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def compute_behavior_metrics(
    attempts: Sequence[AttemptSample],
    lessons: Sequence[LessonSample],
    video_events: dict[str, int],
    recommendation_sets_total: int,
    recommendation_sets_accepted: int,
    now: datetime,
    rapid_guess_ms: int = RAPID_GUESS_THRESHOLD_MS,
) -> BehaviorMetrics:
    total_attempts = len(attempts)
    total_correct = sum(1 for a in attempts if a.is_correct)
    overall_accuracy = total_correct / total_attempts if total_attempts > 0 else 0.0

    total_time_ms = sum(max(0, a.time_spent_ms) for a in attempts)
    practice_time_sec = total_time_ms // 1000
    avg_time_spent_ms = round(total_time_ms / total_attempts) if total_attempts > 0 else 0

    rapid_guess_count = sum(1 for a in attempts if is_rapid_guess(a, rapid_guess_ms))
    rapid_guess_rate = rapid_guess_count / total_attempts if total_attempts > 0 else 0.0

    skip_count = sum(1 for a in attempts if a.is_skipped)
    skip_rate = skip_count / total_attempts if total_attempts > 0 else 0.0

    video_watch_time_sec = sum(max(0, item.watched_sec) for item in lessons)
    total_study_time_sec = practice_time_sec + video_watch_time_sec

    total_lessons_count = len(lessons)
    lessons_opened_count = sum(1 for item in lessons if item.first_opened_at is not None)
    lessons_completed_count = sum(1 for item in lessons if item.completed_at is not None)
    lesson_completion_rate = (
        lessons_completed_count / total_lessons_count if total_lessons_count > 0 else 0.0
    )

    # Tỷ lệ kỹ năng có mở bài giảng trước lần làm bài đầu tiên
    first_attempt_by_skill: dict[int, datetime] = {}
    for a in attempts:
        prev = first_attempt_by_skill.get(a.skill_id)
        if prev is None or a.answered_at < prev:
            first_attempt_by_skill[a.skill_id] = a.answered_at

    first_open_by_skill: dict[int, datetime] = {}
    skills_with_lessons: set[int] = set()
    for item in lessons:
        skills_with_lessons.add(item.skill_id)
        if item.first_opened_at is not None:
            prev = first_open_by_skill.get(item.skill_id)
            if prev is None or item.first_opened_at < prev:
                first_open_by_skill[item.skill_id] = item.first_opened_at

    practiced_skills_with_lessons = [
        sid for sid in first_attempt_by_skill if sid in skills_with_lessons
    ]
    if practiced_skills_with_lessons:
        theory_first_count = sum(
            1
            for sid in practiced_skills_with_lessons
            if sid in first_open_by_skill
            and first_open_by_skill[sid] <= first_attempt_by_skill[sid]
        )
        theory_first_rate = theory_first_count / len(practiced_skills_with_lessons)
    elif lessons_opened_count > 0:
        theory_first_rate = 1.0
    else:
        theory_first_rate = 0.0

    recommendation_acceptance_rate = (
        min(1.0, recommendation_sets_accepted / recommendation_sets_total)
        if recommendation_sets_total > 0
        else 0.0
    )

    # Ngày hoạt động & chuỗi ngày học
    active_dates: set[date] = {a.answered_at.date() for a in attempts}
    for item in lessons:
        if item.first_opened_at is not None:
            active_dates.add(item.first_opened_at.date())
        if item.completed_at is not None:
            active_dates.add(item.completed_at.date())

    today = now.date()
    current_streak_days = compute_streak(active_dates, today)

    # Hoạt động 7 ngày gần nhất
    window_dates = [
        today - timedelta(days=offset) for offset in range(ACTIVITY_WINDOW_DAYS - 1, -1, -1)
    ]
    attempts_by_date: dict[date, list[AttemptSample]] = {d: [] for d in window_dates}
    for a in attempts:
        d = a.answered_at.date()
        if d in attempts_by_date:
            attempts_by_date[d].append(a)

    completed_lessons_by_date: dict[date, int] = {d: 0 for d in window_dates}
    for item in lessons:
        if item.completed_at is not None:
            d = item.completed_at.date()
            if d in completed_lessons_by_date:
                completed_lessons_by_date[d] += 1

    daily_activity = tuple(
        DailyActivity(
            date=d,
            attempts_count=len(attempts_by_date[d]),
            correct_count=sum(1 for a in attempts_by_date[d] if a.is_correct),
            study_time_sec=sum(max(0, a.time_spent_ms) for a in attempts_by_date[d]) // 1000,
            lessons_completed=completed_lessons_by_date[d],
        )
        for d in window_dates
    )

    return BehaviorMetrics(
        total_study_time_sec=total_study_time_sec,
        practice_time_sec=practice_time_sec,
        video_watch_time_sec=video_watch_time_sec,
        total_attempts=total_attempts,
        total_correct=total_correct,
        overall_accuracy=overall_accuracy,
        avg_time_spent_ms=avg_time_spent_ms,
        rapid_guess_count=rapid_guess_count,
        rapid_guess_rate=rapid_guess_rate,
        skip_count=skip_count,
        skip_rate=skip_rate,
        lessons_opened_count=lessons_opened_count,
        lessons_completed_count=lessons_completed_count,
        total_lessons_count=total_lessons_count,
        lesson_completion_rate=lesson_completion_rate,
        theory_first_rate=theory_first_rate,
        recommendation_acceptance_rate=recommendation_acceptance_rate,
        active_days_count=len(active_dates),
        current_streak_days=current_streak_days,
        video_play_count=video_events.get("play", 0),
        video_pause_count=video_events.get("pause", 0),
        video_seek_count=video_events.get("seek", 0),
        daily_activity=daily_activity,
    )


def compute_readiness_forecast(
    p_mastery_list: Sequence[float],
    predicted_correct_list: Sequence[float],
    statuses: Sequence[Literal["not_started", "learning", "mastered"]],
) -> ReadinessForecast:
    total_skills = len(p_mastery_list)
    if total_skills == 0:
        return ReadinessForecast(
            readiness_score=0,
            readiness_level="starting",
            estimated_accuracy=0.0,
            mastered_skills=0,
            learning_skills=0,
            not_started_skills=0,
            total_skills=0,
        )

    mastered = sum(1 for s in statuses if s == "mastered")
    learning = sum(1 for s in statuses if s == "learning")
    not_started = sum(1 for s in statuses if s == "not_started")

    avg_mastery = sum(p_mastery_list) / total_skills
    avg_predicted = sum(predicted_correct_list) / total_skills
    score = round((0.6 * avg_mastery + 0.4 * avg_predicted) * 100)
    score = max(0, min(100, score))

    if mastered == total_skills:
        level: ReadinessLevel = "mastered"
    elif score >= 75 or mastered >= max(1, round(total_skills * 0.6)):
        level = "ready"
    elif learning > 0 or mastered > 0:
        level = "building"
    else:
        level = "starting"

    return ReadinessForecast(
        readiness_score=score,
        readiness_level=level,
        estimated_accuracy=avg_predicted,
        mastered_skills=mastered,
        learning_skills=learning,
        not_started_skills=not_started,
        total_skills=total_skills,
    )
