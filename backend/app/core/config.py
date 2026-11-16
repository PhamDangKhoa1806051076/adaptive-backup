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


settings = Settings()
