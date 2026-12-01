"""Gọi model ngôn ngữ: Ollama (model chạy local) hoặc AI giả (cho test, khi tắt Ollama).

Backend nói chuyện với Ollama qua HTTP API (`/api/chat`, `/api/embed`). Có thể có nhiều máy chạy
Ollama (OLLAMA_URL và AI_HOSTS): mỗi lần gọi chọn máy đầu tiên đang bật và đã có model, máy lỗi
thì chuyển sang máy sau. Mọi thông số chạy model lấy từ cấu hình, không dùng Modelfile.
"""

import hashlib
import json
import math
import re
import threading
import time
from collections.abc import Callable, Iterator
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


class StreamClient(Protocol):
    """Trò chuyện tự do (không ép JSON), trả từng mẩu chữ ngay khi model viết ra."""

    model: str
    last: Reply | None  # số token và cờ bị cắt của lần stream vừa xong

    def chat_stream(self, messages: list[dict], **opts) -> Iterator[str]: ...


class Embedder(Protocol):
    model: str

    def embed(self, texts: list[str]) -> list[list[float]]: ...


def model_for(task: str) -> str:
    """Model dùng cho một việc AI (AI_TASK_MODELS, không ghi thì AI_MODEL)."""
    return settings.AI_TASK_MODELS.get(task) or settings.AI_MODEL


def options(**override) -> dict:
    """Thông số chạy model gửi kèm mỗi lần gọi (đè lên mặc định của server Ollama)."""
    opts = {
        "temperature": settings.AI_TEMPERATURE,
        "num_ctx": settings.AI_NUM_CTX,
        "num_predict": settings.AI_NUM_PREDICT,
        "repeat_penalty": settings.AI_REPEAT_PENALTY,
    }
    if settings.AI_NUM_THREAD:
        opts["num_thread"] = settings.AI_NUM_THREAD
    if settings.AI_SEED is not None:
        opts["seed"] = settings.AI_SEED
    return opts | override


def _full_name(model: str) -> str:
    return model if ":" in model else f"{model}:latest"


class Hosts:
    """Các máy chạy Ollama theo thứ tự ưu tiên; nhớ máy nào có model gì, máy lỗi thì tạm bỏ qua."""

    def __init__(self, urls: dict[str, str], recheck_sec: float):
        self.urls = {name: url.rstrip("/") for name, url in urls.items()}
        self.recheck_sec = recheck_sec
        self._models: dict[str, tuple[float, set[str] | None]] = {}  # None: máy không trả lời
        self._lock = threading.Lock()

    def models_on(self, name: str) -> set[str] | None:
        """Model đã tải trên máy `name`; None nếu máy không trả lời."""
        now = time.monotonic()
        with self._lock:
            cached = self._models.get(name)
        if cached and cached[0] > now:
            return cached[1]
        try:
            r = httpx.get(f"{self.urls[name]}/api/tags", timeout=5)
            r.raise_for_status()
            models: set[str] | None = {_full_name(m["name"]) for m in r.json()["models"]}
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            models = None
        with self._lock:
            self._models[name] = (now + self.recheck_sec, models)
        return models

    def mark_down(self, name: str) -> None:
        with self._lock:
            self._models[name] = (time.monotonic() + self.recheck_sec, None)

    def pick(self, model: str) -> list[tuple[str, str]]:
        """Các máy (tên, địa chỉ) nên thử cho `model`, theo thứ tự."""
        items = list(self.urls.items())
        if len(items) == 1:
            return items  # chỉ một máy: gọi thẳng, lỗi (nếu có) do chính lần gọi báo
        ready, lacking = [], []
        for name, url in items:
            models = self.models_on(name)
            if models is not None:
                (ready if _full_name(model) in models else lacking).append((name, url))
        if ready:
            return ready
        if lacking:
            names = ", ".join(n for n, _ in lacking)
            raise AiError(f"Chưa có model {model} trên máy nào ({names}). Tải: ollama pull {model}")
        raise AiError("Không gọi được Ollama ở máy nào: " + ", ".join(u for _, u in items))


_hosts: Hosts | None = None


def hosts() -> Hosts:
    """Danh sách máy theo cấu hình hiện tại (dựng lại khi cấu hình đổi)."""
    global _hosts
    urls = {"local": settings.OLLAMA_URL, **settings.AI_HOSTS}
    urls = {name: url.rstrip("/") for name, url in urls.items()}
    if _hosts is None or _hosts.urls != urls or _hosts.recheck_sec != settings.AI_HOST_RECHECK_SEC:
        _hosts = Hosts(urls, settings.AI_HOST_RECHECK_SEC)
    return _hosts


class OllamaClient:
    def __init__(self, model: str | None = None, url: str | None = None):
        self.model = model or settings.AI_MODEL
        self.url = url.rstrip("/") if url else None  # chỉ định một máy; None: chọn theo cấu hình
        self.host: str | None = None  # máy đã trả lời lần gọi gần nhất
        self.last: Reply | None = None

    def chat(self, messages: list[dict], schema: dict) -> Reply:
        body = {
            "model": self.model,
            "messages": messages,
            "format": schema,  # Ollama ép đầu ra theo JSON schema
            "stream": False,
            "keep_alive": settings.AI_KEEP_ALIVE,
            "options": options(),
        }
        if settings.AI_THINK is not None:
            body["think"] = settings.AI_THINK
        data = self._post("/api/chat", body)
        try:
            content = data["message"]["content"]
        except (TypeError, KeyError) as e:
            raise AiError(f"Ollama trả về nội dung không đọc được: {str(data)[:200]}") from e
        if not isinstance(content, str):
            raise AiError("Ollama trả về nội dung không phải chữ")
        return Reply(
            content=content,
            prompt_tokens=data.get("prompt_eval_count"),
            output_tokens=data.get("eval_count"),
            truncated=data.get("done_reason") == "length",
        )

    def chat_stream(self, messages: list[dict], **opts) -> Iterator[str]:
        """Gọi /api/chat với stream=true. Chỉ chuyển máy khi chưa nhận được chữ nào."""
        body = {
            "model": self.model,
            "messages": messages,
            "stream": True,
            "keep_alive": settings.AI_KEEP_ALIVE,
            "options": options(**opts),
        }
        if settings.AI_THINK is not None:
            body["think"] = settings.AI_THINK
        pool = None if self.url else hosts()
        targets = [(self.url, self.url)] if self.url else pool.pick(self.model)
        error = AiError("Không có máy Ollama nào để gọi")
        self.last = None
        self.host = None
        for name, url in targets:
            try:
                with httpx.stream(
                    "POST", f"{url}/api/chat", json=body, timeout=settings.AI_TIMEOUT_SEC
                ) as r:
                    if r.status_code != 200:
                        r.read()
                        raise AiError(f"Ollama ({url}) trả lỗi {r.status_code}: {r.text[:300]}")
                    self.host = name
                    for line in r.iter_lines():
                        if not line.strip():
                            continue
                        try:
                            data = json.loads(line)
                        except ValueError as e:
                            raise AiError(f"Ollama trả về dòng không đọc được: {line[:200]}") from e
                        if data.get("error"):
                            raise AiError(f"Ollama báo lỗi: {data['error']}")
                        piece = (data.get("message") or {}).get("content") or ""
                        if piece:
                            yield piece
                        if data.get("done"):
                            self.last = Reply(
                                content="",
                                prompt_tokens=data.get("prompt_eval_count"),
                                output_tokens=data.get("eval_count"),
                                truncated=data.get("done_reason") == "length",
                            )
                    return
            except httpx.HTTPError as e:
                if self.host == name:  # đã nhận chữ từ máy này: không thử máy khác
                    raise AiError(f"Mất kết nối Ollama ở {url}: {e}") from e
                error = AiError(f"Không gọi được Ollama ở {url}: {e}")
                if pool:
                    pool.mark_down(name)
        raise error

    def embed(self, texts: list[str], model: str | None = None) -> list[list[float]]:
        """Vector cho từng đoạn văn (đã chuẩn hóa độ dài), dùng cho kho tri thức."""
        body = {
            "model": model or settings.AI_EMBED_MODEL,
            "input": texts,
            "keep_alive": settings.AI_KEEP_ALIVE,
        }
        vectors = self._post("/api/embed", body).get("embeddings")
        if not isinstance(vectors, list) or len(vectors) != len(texts):
            raise AiError("Ollama trả về vector không đúng số đoạn văn")
        return vectors

    def _post(self, path: str, body: dict) -> dict:
        pool = None if self.url else hosts()
        targets = [(self.url, self.url)] if self.url else pool.pick(body["model"])
        error = AiError("Không có máy Ollama nào để gọi")
        for name, url in targets:
            try:
                r = httpx.post(f"{url}{path}", json=body, timeout=settings.AI_TIMEOUT_SEC)
            except httpx.HTTPError as e:
                error = AiError(f"Không gọi được Ollama ở {url}: {e}")
                if pool:
                    pool.mark_down(name)
                continue
            if r.status_code != 200:
                raise AiError(f"Ollama ({url}) trả lỗi {r.status_code}: {r.text[:300]}")
            try:
                data = r.json()
            except ValueError as e:
                raise AiError(f"Ollama trả về nội dung không đọc được: {r.text[:200]}") from e
            if not isinstance(data, dict):
                raise AiError(f"Ollama trả về nội dung không đọc được: {r.text[:200]}")
            self.host = name
            return data
        raise error


@dataclass
class FakeClient:
    """AI giả: trả lần lượt các câu trả lời có sẵn, hết thì gọi `default`."""

    replies: list[str] = field(default_factory=list)
    default: Callable[[list[dict]], str] | None = None
    model: str = "fake"
    calls: list[list[dict]] = field(default_factory=list)

    last: Reply | None = None

    def chat(self, messages: list[dict], schema: dict) -> Reply:
        self.calls.append([dict(m) for m in messages])
        if self.replies:
            return Reply(self.replies.pop(0))
        if self.default is not None:
            return Reply(self.default(messages))
        raise AiError("AI giả hết câu trả lời")

    def chat_stream(self, messages: list[dict], **opts) -> Iterator[str]:
        """Trả câu trả lời giả theo từng từ, giống model thật đang viết."""
        text = self.chat(messages, {}).content
        self.last = None
        yield from re.findall(r"\S+\s*|\s+", text)
        self.last = Reply(content="", output_tokens=len(text.split()))


class HashEmbedder:
    """Vector giả theo băm từ và cụm 3 ký tự: không cần Ollama, câu giống chữ thì gần nhau.

    Chỉ dùng cho test và máy không tải được model embedding; không hiểu nghĩa như bge-m3.
    """

    model = "hash-256"
    dim = 256

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._one(t) for t in texts]

    def _one(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        words = re.findall(r"\w+", text.lower())
        feats = words + [w[i : i + 3] for w in words if len(w) > 3 for i in range(len(w) - 2)]
        for f in feats:
            h = int.from_bytes(hashlib.blake2b(f.encode(), digest_size=4).digest(), "big")
            vec[h % self.dim] += 1.0 if (h >> 16) & 1 else -1.0
        norm = math.sqrt(sum(x * x for x in vec)) or 1.0
        return [x / norm for x in vec]


class OllamaEmbedder:
    def __init__(self, model: str | None = None):
        self.model = model or settings.AI_EMBED_MODEL
        self._client = OllamaClient()

    def embed(self, texts: list[str]) -> list[list[float]]:
        return self._client.embed(texts, model=self.model)


def get_embedder() -> Embedder | None:
    """Embedding theo AI_EMBED_PROVIDER (tách khỏi AI_PROVIDER: chat giả, vector vẫn thật).

    None (off): kho tri thức chỉ tìm theo từ khóa."""
    if settings.AI_EMBED_PROVIDER == "off":
        return None
    if settings.AI_EMBED_PROVIDER == "fake":
        return HashEmbedder()
    return OllamaEmbedder()


def get_stream_client(
    fake_reply: Callable[[list[dict]], str], model: str | None = None
) -> StreamClient:
    if settings.AI_PROVIDER == "fake":
        return FakeClient(default=fake_reply)
    return OllamaClient(model=model)


def get_client(fake_reply: Callable[[list[dict]], str], model: str | None = None) -> ChatClient:
    """Client theo cấu hình; `fake_reply` là câu trả lời của AI giả cho việc đang chạy."""
    if settings.AI_PROVIDER == "fake":
        return FakeClient(default=fake_reply)
    return OllamaClient(model=model)
