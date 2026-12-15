from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Feedback = Literal["agree", "disagree"]
FeedbackReason = Literal["not_true", "already_fixed", "special_reason", "unclear"]
Severity = Literal["low", "medium", "high"]


class InsightOut(BaseModel):
    id: int
    kind: str
    severity: str
    summary: str
    cause: str | None = None
    impact: str | None = None
    suggestion: str | None
    evidence: dict[str, float]
    user_feedback: Feedback | None = None
    feedback_reason_code: FeedbackReason | None = None
    feedback_note: str | None = None


class InsightFeedbackIn(BaseModel):
    """Người học bấm "Đúng với mình" / "Chưa đúng". Ghi chú chỉ để người xem, AI không đọc."""

    model_config = ConfigDict(str_strip_whitespace=True)

    feedback: Feedback
    reason_code: FeedbackReason | None = None
    note: str | None = Field(default=None, max_length=200)


class InactivityAlertOut(BaseModel):
    """Nghỉ học lâu, tính lúc mở trang (không qua AI)."""

    days_inactive: int
    days_left: int | None
    severity: Severity
    message: str
    suggestion: str


class ChangeOut(BaseModel):
    """Một chỉ số đổi rõ giữa tuần trước và tuần này, câu chữ do code viết."""

    metric: str
    prev: float
    now: float
    n_prev: int
    n_now: int
    # null: không rõ tốt hay xấu (ví dụ mở gợi ý nhiều hơn)
    direction: Literal["improved", "worsened"] | None
    text: str


class DismissedSignalOut(BaseModel):
    kind: str
    reason: str


class BehaviorAnalysisOut(BaseModel):
    # none: chưa phân tích lần nào; insufficient_data: chưa đủ dữ liệu; ready: có kết quả
    state: Literal["none", "insufficient_data", "ready"]
    summary: str | None = None
    insights: list[InsightOut] = []
    generated_at: datetime | None = None
    # Kết quả dựa trên dữ liệu tới lúc này
    analyzed_until: datetime | None = None
    model: str | None = None
    # Đang có lần phân tích chờ chạy hoặc đang chạy
    pending: bool = False
    # Lần phân tích gần nhất bị lỗi (đang hiện kết quả của lần trước đó)
    last_failed: bool = False
    # Số câu trong 30 ngày (đếm lúc mở trang) và số câu cần để phân tích
    answers_count: int = 0
    min_answers: int = 10
    inactivity_alert: InactivityAlertOut | None = None
    changes: list[ChangeOut] = []
    dismissed_signals: list[DismissedSignalOut] = []
    # Các loại có tín hiệu nhưng để lần sau vì đã đủ 3 nhận định
    deferred: list[str] = []


class RefreshOut(BaseModel):
    queued: bool
    reason: Literal["queued", "already_pending", "up_to_date", "insufficient_data"]


class AttentionItemOut(BaseModel):
    kind: str
    severity: Severity


class AttentionLearnerOut(BaseModel):
    """Học viên cần chú ý (cho giảng viên)."""

    user_id: int
    full_name: str
    top_severity: Severity
    kinds: list[str]
    items: list[AttentionItemOut]
    summary: str
    inactivity_alert: InactivityAlertOut | None = None
    generated_at: datetime | None = None


class SkillAssessmentOut(BaseModel):
    skill_id: int
    skill: str
    name: str
    level: str
    confidence: str
    main_error: str
    reason: str
    evidence: dict[str, float]


class PredictionOut(BaseModel):
    low: int
    high: int
    reason: str
    created_at: datetime
    # Có khi phiên kế tiếp đã nộp bài
    actual_percent: int | None = None


class MasteryOut(BaseModel):
    state: Literal["none", "insufficient_data", "ready"]
    skills: list[SkillAssessmentOut] = []
    prediction: PredictionOut | None = None
    # Các dự đoán trước đã có kết quả thật, mới nhất trước
    history: list[PredictionOut] = []
    generated_at: datetime | None = None
    model: str | None = None
    pending: bool = False
    last_failed: bool = False
