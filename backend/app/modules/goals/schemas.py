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
