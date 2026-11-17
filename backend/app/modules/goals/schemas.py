from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class GoalIn(BaseModel):
    """Mục tiêu: % câu đúng Part 5–6 muốn đạt, ngày thi (không bắt buộc), phút học mỗi ngày."""

    target_percent: int = Field(ge=1, le=100)
    exam_date: date | None = None
    daily_minutes: int = Field(ge=5, le=240)


class GoalOut(GoalIn):
    model_config = ConfigDict(from_attributes=True)

    subject_id: int
    updated_at: datetime


class PlacementOut(BaseModel):
    session_id: int
    finished_at: datetime | None
    correct: int
    total: int


class GoalStateOut(BaseModel):
    """Trạng thái thiết lập ban đầu: đã đặt mục tiêu chưa, đã làm kiểm tra đầu vào chưa."""

    goal: GoalOut | None
    placement: PlacementOut | None


PlanStatus = Literal["no_goal", "done", "on_track", "behind", "no_date", "unreachable"]


class PlanOut(BaseModel):
    """Kế hoạch theo mục tiêu.

    current_percent: % câu đúng dự đoán hiện tại (trung bình P(đúng) theo BKT các kỹ năng).
    questions_needed: số câu luyện ước tính để đạt mục tiêu (mô phỏng BKT, luyện kỹ năng yếu nhất
    trước). minutes_needed_per_day: số phút cần mỗi ngày đến ngày thi.
    """

    subject_id: int
    status: PlanStatus
    target_percent: int | None
    current_percent: float
    exam_date: date | None
    days_left: int | None
    daily_minutes: int | None
    minutes_today: int
    questions_needed: int
    minutes_needed: int
    minutes_needed_per_day: int | None
    seconds_per_question: int
    mock_expected_correct: float
    mock_expected_sd: float
    mock_size: int


TaskKind = Literal["resume", "lesson", "practice", "review", "unit_test", "mock"]


class TodayTaskOut(BaseModel):
    """Một việc trong kế hoạch hôm nay.

    reason: vì sao có việc này (mã lý do của luật lộ trình, hoặc UNIT_READY, EXAM_SOON,
    WEEKLY_MOCK, GOAL_GAP). done: đã xong trong ngày, tính từ hoạt động thật của người học.
    """

    key: str
    kind: TaskKind
    reason: str
    skill_id: int | None = None
    skill_name: str | None = None
    lesson_id: int | None = None
    unit_id: int | None = None
    unit_title: str | None = None
    session_id: int | None = None
    size: int | None = None
    minutes: int
    done: bool = False


class TodayOut(BaseModel):
    """Kế hoạch hôm nay: dựng một lần mỗi ngày theo mục tiêu, đủ số phút mỗi ngày.

    budget_minutes: số phút mục tiêu hôm nay (phút/ngày đã đặt, cộng thêm khi đang thiếu).
    """

    subject_id: int
    day: date
    budget_minutes: int
    planned_minutes: int
    done_minutes: int
    plan_status: PlanStatus
    days_left: int | None
    tasks: list[TodayTaskOut]
