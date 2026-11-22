from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class InsightOut(BaseModel):
    kind: str
    severity: str
    summary: str
    suggestion: str | None
    evidence: dict[str, float]


class BehaviorAnalysisOut(BaseModel):
    # none: chưa phân tích lần nào; insufficient_data: chưa đủ dữ liệu; ready: có kết quả
    state: Literal["none", "insufficient_data", "ready"]
    summary: str | None = None
    insights: list[InsightOut] = []
    generated_at: datetime | None = None
    model: str | None = None
    # Đang có lần phân tích chờ chạy hoặc đang chạy
    pending: bool = False
    # Lần phân tích gần nhất bị lỗi (đang hiện kết quả của lần trước đó)
    last_failed: bool = False


class RefreshOut(BaseModel):
    queued: bool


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
