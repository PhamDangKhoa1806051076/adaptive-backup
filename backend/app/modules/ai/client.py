"""Gọi model ngôn ngữ: Ollama (model chạy local) hoặc AI giả (cho test, khi tắt Ollama)."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Protocol

import httpx

from app.core.config import settings


class AiError(Exception):
    """Không gọi được model (Ollama tắt, chưa tải model, quá thời gian…)."""


@dataclass
class Reply:
    content: str
    prompt_tokens: int | None = None
    output_tokens: int | None = None
    truncated: bool = False  # bị cắt vì chạm giới hạn token trả lời


class ChatClient(Protocol):
    model: str

    def chat(self, messages: list[dict], schema: dict) -> Reply: ...


class OllamaClient:
    def __init__(self, model: str | None = None, url: str | None = None):
        self.model = model or settings.AI_MODEL
        self.url = (url or settings.OLLAMA_URL).rstrip("/")

    def chat(self, messages: list[dict], schema: dict) -> Reply:
        body = {
            "model": self.model,
            "messages": messages,
            "format": schema,  # Ollama ép đầu ra theo JSON schema
            "stream": False,
            "keep_alive": settings.AI_KEEP_ALIVE,
            "options": {
                "temperature": settings.AI_TEMPERATURE,
                "num_ctx": settings.AI_NUM_CTX,
                "num_predict": settings.AI_NUM_PREDICT,
            },
        }
        try:
            r = httpx.post(f"{self.url}/api/chat", json=body, timeout=settings.AI_TIMEOUT_SEC)
        except httpx.HTTPError as e:
            raise AiError(f"Không gọi được Ollama ở {self.url}: {e}") from e
        if r.status_code != 200:
            raise AiError(f"Ollama trả lỗi {r.status_code}: {r.text[:300]}")
        try:
            data = r.json()
            content = data["message"]["content"]
        except (ValueError, TypeError, KeyError) as e:
            raise AiError(f"Ollama trả về nội dung không đọc được: {r.text[:200]}") from e
        if not isinstance(content, str):
            raise AiError("Ollama trả về nội dung không phải chữ")
        return Reply(
            content=content,
            prompt_tokens=data.get("prompt_eval_count"),
            output_tokens=data.get("eval_count"),
            truncated=data.get("done_reason") == "length",
        )


@dataclass
class FakeClient:
    """AI giả: trả lần lượt các câu trả lời có sẵn, hết thì gọi `default`."""

    replies: list[str] = field(default_factory=list)
    default: Callable[[list[dict]], str] | None = None
    model: str = "fake"
    calls: list[list[dict]] = field(default_factory=list)

    def chat(self, messages: list[dict], schema: dict) -> Reply:
        self.calls.append([dict(m) for m in messages])
        if self.replies:
            return Reply(self.replies.pop(0))
        if self.default is not None:
            return Reply(self.default(messages))
        raise AiError("AI giả hết câu trả lời")


def get_client(fake_reply: Callable[[list[dict]], str], model: str | None = None) -> ChatClient:
    """Client theo cấu hình; `fake_reply` là câu trả lời của AI giả cho việc đang chạy."""
    if settings.AI_PROVIDER == "fake":
        return FakeClient(default=fake_reply)
    return OllamaClient(model=model)
