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

    APP_TIMEZONE: str = "Asia/Ho_Chi_Minh"  # ranh giới ngày khi đếm ngày học

    # Thu thập hành vi
    RAPID_GUESS_MS: int = 3000  # trả lời nhanh hơn ngưỡng này bị coi là đoán mò
    ATTEMPT_TIME_CAP_MS: int = 180_000  # một câu tính tối đa 3 phút thời gian tập trung
    SESSION_TIMEOUT_MIN: int = 120  # phiên không hoạt động quá lâu thì tự đóng (timeout)


settings = Settings()
