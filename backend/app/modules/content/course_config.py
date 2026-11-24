"""Cấu hình riêng của một khóa, lưu ở courses.config (khối `ai` tùy chọn trong course.json).

Khóa không khai báo thì dùng mặc định. Nạp khóa mới hay chỉnh ngưỡng chỉ cần sửa course.json.
"""

import re

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

ERROR_CODE_PATTERN = r"^[a-z0-9][a-z0-9_-]{0,49}$"


class ThresholdOverrides(BaseModel):
    """Mức tham khảo khai báo theo khóa; None là dùng mặc định (modules/ai/thresholds.py)."""

    model_config = ConfigDict(extra="forbid")

    rapid_guess_rate: float | None = Field(default=None, gt=0, le=1)
    rush_sec: float | None = Field(default=None, gt=0)
    slow_sec: float | None = Field(default=None, gt=0)
    hint_rate: float | None = Field(default=None, gt=0, le=1)
    answer_change_rate: float | None = Field(default=None, gt=0, le=1)
    abandon_rate: float | None = Field(default=None, gt=0, le=1)
    skip_rate: float | None = Field(default=None, gt=0, le=1)
    video_watched_min: float | None = Field(default=None, gt=0, le=100)
    focus_lost_per_session: float | None = Field(default=None, gt=0)
    idle_per_session: float | None = Field(default=None, gt=0)
    lesson_focus_lost_per_view: float | None = Field(default=None, gt=0)
    lesson_idle_per_view: float | None = Field(default=None, gt=0)
    cram_share: float | None = Field(default=None, gt=0, le=1)
    late_night_share: float | None = Field(default=None, gt=0, le=1)


class AiConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Vai của AI: "đang hỗ trợ người học {subject}"; thiếu thì dùng tên khóa
    subject: str | None = Field(default=None, min_length=1, max_length=200)
    # Trả lời nhanh hơn mức này là đoán mò (áp dụng từ lúc khai báo, dữ liệu cũ không đổi)
    rapid_guess_ms: int | None = Field(default=None, ge=500, le=60_000)
    behavior_thresholds: ThresholdOverrides = Field(default_factory=ThresholdOverrides)
    # Danh mục lỗi tư duy của khóa: {mã: tên}; phương án sai trỏ tới bằng error_code
    errors: dict[str, str] = Field(default_factory=dict)

    @field_validator("errors")
    @classmethod
    def _error_codes(cls, value: dict[str, str]) -> dict[str, str]:
        for code, name in value.items():
            if not re.match(ERROR_CODE_PATTERN, code) or not name.strip():
                raise ValueError(f"mã lỗi '{code}' không hợp lệ hoặc thiếu tên")
        return value


class CourseConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ai: AiConfig = Field(default_factory=AiConfig)


def parse_course_config(raw: dict | None) -> CourseConfig:
    """Cấu hình đã lưu trong database. Hỏng thì dùng mặc định để không chặn việc học."""
    try:
        return CourseConfig.model_validate(raw or {})
    except ValidationError:
        return CourseConfig()
