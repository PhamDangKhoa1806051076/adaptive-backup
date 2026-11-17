from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )
    DATABASE_URL: str
    TEST_DATABASE_URL: str = ""
    JWT_SECRET: str = Field(min_length=32)
    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # Ngưỡng luật lộ trình (app/modules/path/policy.py). Số tạm, chỉnh lại khi có tham số BKT
    # ước lượng từ dữ liệu thật.
    PATH_STUCK_MIN_ATTEMPTS: int = 10
    PATH_STUCK_MAX_P: float = 0.5
    PATH_SKIP_LESSON_MIN_ATTEMPTS: int = 5
    PATH_SKIP_LESSON_MIN_WRONG: int = 3
    PATH_MAX_STREAK: int = 6
    # Phiên luyện thông minh (app/modules/path/selection.py)
    ADAPTIVE_REVIEW_EVERY: int = 3
    ADAPTIVE_EASY_BELOW: float = 0.4
    ADAPTIVE_MEDIUM_BELOW: float = 0.7
    # Cờ hành vi (app/modules/analytics/flags.py)
    APP_TIMEZONE: str = "Asia/Ho_Chi_Minh"  # ranh giới ngày khi đếm ngày học
    RAPID_MIN_MS: int = 3000
    RAPID_FRACTION: float = 0.10
    RAPID_MIN_SAMPLES: int = 20
    RAPID_DEFAULT_SINGLE_MS: int = 4000  # câu lẻ (Part 5) khi chưa đủ dữ liệu
    RAPID_DEFAULT_PASSAGE_MS: int = 8000  # câu theo đoạn văn (Part 6)
    RUSHING_WINDOW: int = 10
    RUSHING_MIN_RATE: float = 0.3
    ABANDON_IDLE_MINUTES: int = 30
    ABANDON_LOOKBACK: int = 3
    ABANDON_MIN_COUNT: int = 2
    ABANDON_SHORT_SIZE: int = 5
    CRAM_WINDOW_DAYS: int = 14
    CRAM_MIN_ATTEMPTS: int = 30
    CRAM_MIN_SHARE: float = 0.6
    CRAM_MAX_ACTIVE_DAYS: int = 2
    OVERDUE_GRACE_DAYS: int = 2
    OVERDUE_BLOCK_COUNT: int = 3


settings = Settings()
