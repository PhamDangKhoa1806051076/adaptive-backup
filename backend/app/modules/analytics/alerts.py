"""Cảnh báo hành vi học tập dựa trên trạng thái kỹ năng và chỉ số hoạt động.

Module thuần Python: không phụ thuộc SQLAlchemy, database hay FastAPI.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from app.modules.analytics.metrics import BehaviorMetrics
from app.modules.path import policy

AlertCode = Literal[
    "RAPID_GUESSING",
    "SKIP_LESSON",
    "WHEEL_SPINNING",
    "HIGH_SKIP_RATE",
    "REVIEW_OVERDUE",
]
AlertSeverity = Literal["info", "warning", "danger"]
AlertAction = Literal["lesson", "practice"]


@dataclass(frozen=True)
class BehaviorAlert:
    code: AlertCode
    severity: AlertSeverity
    title: str
    message: str
    skill_id: int | None
    lesson_id: int | None
    action: AlertAction | None


def detect_alerts(
    skills: Sequence[policy.SkillState],
    metrics: BehaviorMetrics,
    now: datetime,
    cfg: policy.PolicyConfig = policy.DEFAULT_POLICY_CONFIG,
) -> list[BehaviorAlert]:
    alerts: list[BehaviorAlert] = []

    # 1. Luyện tập chững lại (Wheel-spinning / Stuck)
    for skill in skills:
        if policy.is_stuck(skill, cfg):
            pct = round(skill.p * 100)
            alerts.append(
                BehaviorAlert(
                    code="WHEEL_SPINNING",
                    severity="danger",
                    title=f"Cần củng cố: {skill.name}",
                    message=(
                        f"Đã làm {skill.attempts} câu nhưng mức nắm vững ở {pct}%. "
                        "Nên xem lại bài giảng."
                    ),
                    skill_id=skill.skill_id,
                    lesson_id=skill.lesson_id,
                    action="lesson" if skill.lesson_id is not None else "practice",
                )
            )
            break

    # 2. Bỏ qua bài giảng lý thuyết (Skip lesson)
    for skill in skills:
        if policy.skipped_lesson(skill, cfg):
            alerts.append(
                BehaviorAlert(
                    code="SKIP_LESSON",
                    severity="warning",
                    title=f"Chưa xem lý thuyết: {skill.name}",
                    message=f"Sai {skill.wrong}/{skill.attempts} câu khi chưa mở bài học.",
                    skill_id=skill.skill_id,
                    lesson_id=skill.lesson_id,
                    action="lesson",
                )
            )
            break

    # 3. Trả lời quá vội (Rapid guessing)
    if metrics.total_attempts >= 4 and (
        metrics.rapid_guess_count >= 3 or metrics.rapid_guess_rate >= 0.25
    ):
        alerts.append(
            BehaviorAlert(
                code="RAPID_GUESSING",
                severity="warning",
                title="Làm bài khá vội",
                message=(
                    f"Có {metrics.rapid_guess_count} câu chọn sai dưới 4 giây. "
                    "Hãy đọc kỹ dấu hiệu câu trước khi nộp."
                ),
                skill_id=None,
                lesson_id=None,
                action=None,
            )
        )

    # 4. Bỏ qua nhiều câu hỏi
    if metrics.total_attempts >= 5 and metrics.skip_rate >= 0.25:
        alerts.append(
            BehaviorAlert(
                code="HIGH_SKIP_RATE",
                severity="info",
                title="Tỷ lệ bỏ qua câu cao",
                message=(
                    f"Đã bỏ qua {metrics.skip_count}/{metrics.total_attempts} câu hỏi "
                    "trong quá trình luyện tập."
                ),
                skill_id=None,
                lesson_id=None,
                action=None,
            )
        )

    # 5. Đến hạn ôn tập định kỳ
    overdue = [s for s in skills if s.due_at is not None and s.due_at <= now]
    if overdue:
        overdue_sorted = sorted(overdue, key=lambda s: (s.due_at, s.skill_id))
        first_due = overdue_sorted[0]
        alerts.append(
            BehaviorAlert(
                code="REVIEW_OVERDUE",
                severity="info",
                title=f"Đến hạn ôn tập ({len(overdue)} kỹ năng)",
                message=f"Ưu tiên ôn lại {first_due.name} để duy trì mức thành thạo.",
                skill_id=first_due.skill_id,
                lesson_id=None,
                action="practice",
            )
        )

    return alerts
