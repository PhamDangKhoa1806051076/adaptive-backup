from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

# Sự kiện gửi từ trang bài học. session_start/end, hint_open thuộc phiên làm bài.
LessonEventType = Literal[
    "open",
    "play",
    "pause",
    "seek",
    "ended",
    "complete",
    "idle_start",
    "idle_end",
    "focus_lost",
    "focus_back",
]


class GoalIn(BaseModel):
    target_percent: int = Field(ge=1, le=100)
    exam_date: date | None = None
    daily_minutes: int = Field(ge=5, le=240)


class GoalOut(GoalIn):
    model_config = ConfigDict(from_attributes=True)

    course_id: int
    updated_at: datetime


class LessonEventIn(BaseModel):
    type: LessonEventType
    # Vị trí trong video (giây) lúc xảy ra sự kiện
    position_sec: int | None = Field(default=None, ge=0, le=6 * 3600)
    # Thời điểm trên máy người học; chỉ dùng khi lệch không quá 15 phút so với máy chủ
    at: datetime | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class LessonEventsIn(BaseModel):
    events: list[LessonEventIn] = Field(min_length=1, max_length=50)


class LessonProgressOut(BaseModel):
    lesson_id: int
    watched_sec: int = 0
    last_position_sec: int = 0
    duration_sec: int | None = None
    completed_at: datetime | None = None
    completed_via: str | None = None
