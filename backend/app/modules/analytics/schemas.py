from datetime import date

from pydantic import BaseModel


class PeriodMetricsOut(BaseModel):
    """Chỉ số của một khoảng 7 ngày. Tỉ lệ là số từ 0 đến 1, null khi chưa có câu nào."""

    active_days: int
    minutes: int
    questions: int
    accuracy: float | None
    median_time_ms: int | None
    rapid_guess_rate: float | None
    sessions: int
    abandoned_sessions: int
    recommendations_shown: int
    recommendations_accepted: int


class DailyMinutesOut(BaseModel):
    day: date
    minutes: int


class SkillRefOut(BaseModel):
    skill_id: int
    skill_name: str


class BehaviorFlagsOut(BaseModel):
    """Cờ đang bật. Mỗi cờ ứng với một thay đổi trong gợi ý hoặc phiên luyện."""

    rushing_skills: list[SkillRefOut]  # gợi ý RUSHING (xem lại bài)
    short_sessions: bool  # phiên luyện thông minh rút ngắn vì hay bỏ dở
    cramming: bool  # học dồn vào 1–2 ngày
    overdue_reviews: int  # số kỹ năng quá hạn ôn hơn OVERDUE_GRACE_DAYS ngày
    review_first: bool  # gợi ý REVIEW_FIRST, tạm dừng bài mới


class AnalyticsSummaryOut(BaseModel):
    subject_id: int
    this_week: PeriodMetricsOut  # 7 ngày gần nhất, tính cả hôm nay
    last_week: PeriodMetricsOut  # 7 ngày trước đó
    daily: list[DailyMinutesOut]  # 14 ngày, cũ trước
    flags: BehaviorFlagsOut
