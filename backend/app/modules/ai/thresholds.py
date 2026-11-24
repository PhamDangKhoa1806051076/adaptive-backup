"""Mức tham khảo và cỡ mẫu tối thiểu cho tín hiệu hành vi.

Mặc định dùng cho mọi khóa; khóa khai báo riêng trong khối `ai.behavior_thresholds` của course.json
thì lấy giá trị của khóa. Không đặt ngoại lệ theo mã khóa ở đây.
"""

from dataclasses import dataclass, replace

from app.modules.content.course_config import AiConfig


@dataclass(frozen=True)
class BehaviorThresholds:
    # Mức tham khảo
    rapid_guess_rate: float = 0.15
    rush_sec: float = 12
    slow_sec: float = 40
    hint_rate: float = 0.2
    answer_change_rate: float = 0.3
    abandon_rate: float = 0.3
    skip_rate: float = 0.2
    video_watched_min: float = 80
    focus_lost_per_session: float = 0.5
    idle_per_session: float = 0.5
    lesson_focus_lost_per_view: float = 1.0
    lesson_idle_per_view: float = 0.5
    cram_share: float = 0.65
    late_night_share: float = 0.3
    few_days: int = 2  # số ngày học trong 7 ngày coi là ít
    cram_sessions: int = 3
    cram_minutes: int = 20
    inactive_days: int = 5
    # Vượt mức này thì AI không được bác
    hard_rapid_guess_rate: float = 0.4
    hard_abandon_rate: float = 0.6
    # Ngữ cảnh cho phép AI bác
    strong_correct_rate: float = 0.85
    exam_near_days: int = 5
    # Cỡ mẫu tối thiểu: thiếu thì không ra tín hiệu
    min_answers: int = 10
    min_sessions: int = 4
    min_lesson_views: int = 2
    min_left_lessons: int = 1
    min_days_known: int = 7  # đã học ít nhất chừng này ngày mới xét nhịp học


DEFAULT_THRESHOLDS = BehaviorThresholds()


def thresholds_for(config: AiConfig) -> BehaviorThresholds:
    return replace(DEFAULT_THRESHOLDS, **config.behavior_thresholds.model_dump(exclude_none=True))
