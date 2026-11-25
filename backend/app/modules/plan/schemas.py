from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

LessonStatus = Literal["continue", "skip_mastered", "review_urgent", "extra_practice", "locked"]
ItemKind = Literal["new_lesson", "review", "practice", "unit_test", "mock"]


class LessonStateOut(BaseModel):
    lesson_id: int | None
    code: str
    title: str
    unit: str | None = None
    minutes: int | None = None
    status: LessonStatus
    reason: str
    done: bool = False


class PlanItemOut(BaseModel):
    id: int
    day: date
    position: int
    kind: ItemKind
    lesson_id: int | None
    lesson_title: str | None = None
    skill_id: int | None
    skill_name: str | None = None
    difficulty: int | None
    minutes: int
    reason: str
    # todo, done; skipped = người học báo "quá khó"
    status: Literal["todo", "done", "skipped"]


class PlanDayOut(BaseModel):
    day: date
    minutes: int
    items: list[PlanItemOut]


class PlanGoalOut(BaseModel):
    daily_minutes: int
    days_left: int | None
    target_percent: int | None
    set_by_learner: bool


class PlanOut(BaseModel):
    # none: chưa có lộ trình; ready: có lộ trình
    state: Literal["none", "ready"]
    pending: bool = False
    last_failed: bool = False
    version: int | None = None
    # ai: AI lập (đã qua hậu kiểm); fallback: AI lỗi, code tự lập
    source: Literal["ai", "fallback"] | None = None
    on_track: bool | None = None
    summary: str | None = None
    goal: PlanGoalOut | None = None
    lessons: list[LessonStateOut] = []
    days: list[PlanDayOut] = []
    generated_at: datetime | None = None
    model: str | None = None
    # Code chỉnh gì trên kết quả AI (để báo cáo, giảng viên xem)
    adjusted: list[str] = []


class PlanItemFeedbackIn(BaseModel):
    """Người học bấm "Đã xong", "Quá khó" (lập lại lộ trình) hoặc bỏ đánh dấu."""

    status: Literal["done", "too_hard", "todo"]


class PlanItemFeedbackOut(BaseModel):
    item: PlanItemOut
    replan_queued: bool
