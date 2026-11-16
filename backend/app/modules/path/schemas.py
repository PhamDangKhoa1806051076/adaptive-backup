from datetime import datetime

from pydantic import BaseModel

from app.models.path import ReasonCode
from app.modules.path.policy import Action


class RecommendationOut(BaseModel):
    """One suggestion shown to the learner. rank 0 is the main one, 1–2 are alternatives."""

    id: int
    rank: int
    reason_code: ReasonCode
    # resume: làm tiếp phiên session_id; lesson: xem bài lesson_id; practice: luyện skill_id
    action: Action
    skill_id: int | None
    skill_name: str | None
    lesson_id: int | None
    session_id: int | None
    p_mastery: float | None
    message: str


class RecommendationAcceptOut(BaseModel):
    id: int
    accepted_at: datetime
