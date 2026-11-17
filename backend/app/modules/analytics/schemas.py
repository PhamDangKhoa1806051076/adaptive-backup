"""Schemas cho API phân tích hành vi, dự báo năng lực và lộ trình chi tiết."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

from app.modules.analytics.alerts import AlertAction, AlertCode, AlertSeverity
from app.modules.analytics.metrics import ReadinessLevel
from app.modules.analytics.segments import SegmentCode
from app.modules.bkt.engine import MasteryStatus

LessonStatusLiteral = Literal["not_started", "in_progress", "completed"]


class DailyActivityOut(BaseModel):
    date: date
    attempts_count: int
    correct_count: int
    study_time_sec: int
    lessons_completed: int


class BehaviorMetricsOut(BaseModel):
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
    daily_activity: list[DailyActivityOut]


class BehaviorAlertOut(BaseModel):
    code: AlertCode
    severity: AlertSeverity
    title: str
    message: str
    skill_id: int | None
    lesson_id: int | None
    action: AlertAction | None


class LearnerSegmentOut(BaseModel):
    code: SegmentCode
    label: str
    summary: str
    advice: str


class MasteryTrajectoryPointOut(BaseModel):
    attempt_index: int
    answered_at: datetime
    skill_id: int
    skill_name: str
    is_correct: bool
    time_spent_ms: int
    p_mastery_before: float
    p_mastery_after: float
    predicted_correct: float


class SkillAnalyticsDetailOut(BaseModel):
    skill_id: int
    skill_code: str
    skill_name: str
    description: str | None
    depth: int
    prerequisite_ids: list[int]
    is_unlocked: bool
    status: MasteryStatus
    p_mastery: float
    predicted_correct: float
    p_init: float
    p_learn: float
    p_guess: float
    p_slip: float
    attempts_count: int
    correct_count: int
    avg_time_spent_ms: int
    lesson_id: int | None
    lesson_status: LessonStatusLiteral
    review_due_at: datetime | None
    review_interval_days: float | None
    review_reps: int | None


class ReadinessForecastOut(BaseModel):
    readiness_score: int
    readiness_level: ReadinessLevel
    estimated_accuracy: float
    mastered_skills: int
    learning_skills: int
    not_started_skills: int
    total_skills: int


class SubjectAnalyticsOut(BaseModel):
    subject_id: int
    metrics: BehaviorMetricsOut
    segment: LearnerSegmentOut
    alerts: list[BehaviorAlertOut]
    readiness: ReadinessForecastOut
    skills: list[SkillAnalyticsDetailOut]
    trajectory: list[MasteryTrajectoryPointOut]
