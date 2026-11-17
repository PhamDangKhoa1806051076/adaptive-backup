"""Phân nhóm phong cách và thói quen học tập của người học (Learner Segmentation).

Module thuần Python: không phụ thuộc SQLAlchemy, database hay FastAPI.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from app.modules.analytics.metrics import BehaviorMetrics
from app.modules.path import policy

SegmentCode = Literal[
    "NEW_EXPLORER",
    "RUSHED_RESPONDER",
    "PERSISTENT_STRUGGLER",
    "PRACTICE_FIRST",
    "METHODICAL_LEARNER",
]


@dataclass(frozen=True)
class LearnerSegment:
    code: SegmentCode
    label: str
    summary: str
    advice: str


def classify_segment(
    metrics: BehaviorMetrics,
    skills: Sequence[policy.SkillState],
    cfg: policy.PolicyConfig = policy.DEFAULT_POLICY_CONFIG,
) -> LearnerSegment:
    if metrics.total_attempts < 5 and metrics.lessons_completed_count == 0:
        return LearnerSegment(
            code="NEW_EXPLORER",
            label="Mới bắt đầu",
            summary="Đang làm quen với lộ trình học của môn.",
            advice="Làm bài kiểm tra đầu vào hoặc học bài giảng nền tảng đầu tiên.",
        )

    if metrics.total_attempts >= 4 and (
        metrics.rapid_guess_rate >= 0.25 or metrics.skip_rate >= 0.30
    ):
        return LearnerSegment(
            code="RUSHED_RESPONDER",
            label="Phản xạ vội",
            summary="Tốc độ trả lời nhanh nhưng tỷ lệ sai hoặc bỏ qua còn cao.",
            advice="Dành thêm vài giây phân tích từ khóa trước và sau chỗ trống.",
        )

    has_stuck = any(policy.is_stuck(s, cfg) for s in skills)
    if has_stuck or (metrics.total_attempts >= 8 and metrics.overall_accuracy < 0.50):
        return LearnerSegment(
            code="PERSISTENT_STRUGGLER",
            label="Cần củng cố nền tảng",
            summary="Đã luyện tập nhiều lượt nhưng độ chính xác chưa ổn định.",
            advice="Quay lại đọc kỹ bài giảng và hoàn thành kỹ năng tiên quyết trước.",
        )

    if metrics.total_attempts >= 5 and metrics.theory_first_rate < 0.40:
        return LearnerSegment(
            code="PRACTICE_FIRST",
            label="Thực hành trước",
            summary="Ưu tiên làm bài tập trực tiếp trước khi xem bài giảng lý thuyết.",
            advice="Kết hợp xem tóm tắt lý thuyết ở những chuyên đề có tỷ lệ đúng dưới 70%.",
        )

    return LearnerSegment(
        code="METHODICAL_LEARNER",
        label="Học bài bản",
        summary="Kết hợp học lý thuyết và luyện tập đều đặn theo lộ trình.",
        advice="Duy trì nhịp độ hiện tại và ôn tập đúng lịch các kỹ năng đã đạt.",
    )
