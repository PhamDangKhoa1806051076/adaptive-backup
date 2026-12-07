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

    # Gọi AI (LLM chạy local qua Ollama). Mỗi máy ghi đè trong backend/.env, xem README mục 3
    AI_PROVIDER: Literal["ollama", "fake"] = "ollama"  # fake: AI giả, chạy không cần Ollama
    OLLAMA_URL: str = "http://127.0.0.1:11434"
    # Máy khác chạy Ollama (trong LAN hoặc Tailscale), vd {"may_ban": "http://100.64.0.2:11434"}.
    # Thử OLLAMA_URL trước rồi tới các máy này theo thứ tự; máy tắt hoặc chưa có model thì bỏ qua
    AI_HOSTS: dict[str, str] = {}
    AI_HOST_RECHECK_SEC: int = 30  # máy vừa lỗi thì sau chừng này giây mới hỏi lại
    AI_MODEL: str = "qwen3:4b-instruct"
    # Model riêng theo việc, vd {"explain": "gemma3:4b"}; việc không ghi dùng AI_MODEL. Máy yếu nên
    # để trống: hai model khác nhau phải nạp lần lượt vào bộ nhớ
    AI_TASK_MODELS: dict[str, str] = {}
    AI_EMBED_MODEL: str = "bge-m3"  # tạo vector cho kho tri thức (RAG)
    # Tách khỏi AI_PROVIDER: máy yếu để chat giả nhưng vẫn nhúng vector thật bằng bge-m3.
    # fake: vector băm từ (test), off: chỉ tìm theo từ khóa
    AI_EMBED_PROVIDER: Literal["ollama", "fake", "off"] = "ollama"
    AI_NUM_CTX: int = 8192  # độ dài ngữ cảnh (token); tăng thì tốn bộ nhớ hơn
    # Giới hạn token trả lời (chặn lặp chữ vô hạn). Đánh giá năng lực khóa 12-16 kỹ năng cần ~2000
    AI_NUM_PREDICT: int = 2560
    AI_TEMPERATURE: float = 0.1
    AI_REPEAT_PENALTY: float = 1.1  # giảm lặp ý khi viết tiếng Việt
    AI_NUM_THREAD: int | None = (
        None  # máy chỉ CPU: số nhân thật (vd 4); không đặt thì Ollama tự chọn
    )
    AI_SEED: int | None = None  # đặt cố định (vd 42) để chạy lại cho cùng kết quả
    AI_THINK: bool | None = None  # model có chế độ suy nghĩ (vd qwen3.5): false để tắt
    AI_TIMEOUT_SEC: int = 300  # lần gọi đầu phải chờ nạp model; máy chỉ CPU nên tăng
    AI_KEEP_ALIVE: str = "10m"  # giữ model trong bộ nhớ bao lâu sau lần gọi cuối
    AI_MAX_FIXES: int = 2  # số lần cho AI sửa khi kết quả sai mẫu hoặc sai số liệu
    AI_WORKER: bool = True  # chạy nền các lần gọi AI trong backend

    # Gia sư trò chuyện (chat có RAG)
    TUTOR_TOP_K: int = 4  # số đoạn trích đưa vào mỗi câu hỏi
    TUTOR_HISTORY_TURNS: int = 6  # số tin gần nhất đưa lại cho model
    TUTOR_NUM_PREDICT: int = 768  # giới hạn token mỗi câu trả lời (nhỏ hơn AI_NUM_PREDICT)
    TUTOR_TEMPERATURE: float = 0.3  # trò chuyện cần tự nhiên hơn các việc phân tích
    TUTOR_MAX_QUESTION: int = 1000  # số ký tự tối đa của một câu hỏi
    # Backend khởi động thì tự đồng bộ kho tri thức và nhúng đoạn chưa có vector (chạy nền)
    TUTOR_AUTO_INDEX: bool = True
    # Tư vấn tuyển sinh công khai (không đăng nhập): câu hỏi ngắn hơn để chống spam
    ADMISSION_MAX_QUESTION: int = 500


settings = Settings()
