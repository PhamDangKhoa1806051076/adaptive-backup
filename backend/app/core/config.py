from pathlib import Path
from typing import Literal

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

    # Gọi AI (LLM chạy local qua Ollama)
    AI_PROVIDER: Literal["ollama", "fake"] = "ollama"  # fake: AI giả, chạy không cần Ollama
    OLLAMA_URL: str = "http://127.0.0.1:11434"
    AI_MODEL: str = "qwen2.5:7b"
    AI_NUM_CTX: int = 8192  # độ dài ngữ cảnh (token); tăng thì tốn bộ nhớ card hơn
    AI_NUM_PREDICT: int = 1200  # giới hạn token trả lời, để model nhỏ không lặp chữ vô hạn
    AI_TEMPERATURE: float = 0.2
    AI_TIMEOUT_SEC: int = 300  # lần gọi đầu phải chờ nạp model
    AI_KEEP_ALIVE: str = "10m"  # giữ model trong card bao lâu sau lần gọi cuối
    AI_MAX_FIXES: int = 2  # số lần cho AI sửa khi kết quả sai mẫu hoặc sai số liệu
    AI_WORKER: bool = True  # chạy nền các lần gọi AI trong backend


settings = Settings()
