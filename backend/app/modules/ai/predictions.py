"""Đối chiếu dự đoán với kết quả thật.

Tách riêng để practice.service gọi được mà không bị vòng import.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.activity import PracticeSession
from app.models.ai import ScorePrediction

# Các loại phiên mà dự đoán "phiên luyện tập kế tiếp" nói tới
PREDICTED_MODES = ("lesson_exercise", "practice")


def record_actual(db: Session, s: PracticeSession) -> ScorePrediction | None:
    """Phiên vừa nộp bài: ghi kết quả thật vào dự đoán mới nhất làm trước khi phiên bắt đầu."""
    if s.end_reason != "submitted" or s.mode not in PREDICTED_MODES or not s.total:
        return None
    pred = db.scalar(
        select(ScorePrediction)
        .where(
            ScorePrediction.user_id == s.user_id,
            ScorePrediction.course_id == s.course_id,
            ScorePrediction.scope == "next_practice",
            ScorePrediction.created_at <= s.started_at,
        )
        .order_by(ScorePrediction.id.desc())
        .limit(1)
    )
    if pred is None or pred.target_session_id is not None:
        return None
    pred.target_session_id = s.id
    pred.actual_percent = round(100 * s.correct / s.total)
    return pred
