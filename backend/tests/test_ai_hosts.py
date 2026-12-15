"""Gọi Ollama: thông số chạy, nhiều máy host, model theo việc, embedding."""

import httpx
import pytest

from app.core.config import settings
from app.modules.ai import client as ai_client
from app.modules.ai.client import AiError, OllamaClient, model_for, options

A, B = "http://10.0.0.1:11434", "http://10.0.0.2:11434"
OK = {"message": {"content": "{}"}, "prompt_eval_count": 1, "eval_count": 1}


@pytest.fixture
def two_hosts(monkeypatch):
    monkeypatch.setattr(settings, "OLLAMA_URL", A)
    monkeypatch.setattr(settings, "AI_HOSTS", {"may_ban": B})
    monkeypatch.setattr(ai_client, "_hosts", None)


def _ollama(monkeypatch, tags: dict[str, list[str] | None], down: set[str] = frozenset()):
    """Giả các máy Ollama: `tags` là model trên từng máy (None: máy tắt). Trả về các lần gọi."""
    calls = []

    def get(url, timeout):
        base = url.rsplit("/api/", 1)[0]
        calls.append(("GET", url))
        if tags.get(base) is None:
            raise httpx.ConnectError("tắt")
        return httpx.Response(
            200,
            json={"models": [{"name": n} for n in tags[base]]},
            request=httpx.Request("GET", url),
        )

    def post(url, json, timeout):
        calls.append(("POST", url))
        if url.rsplit("/api/", 1)[0] in down or tags.get(url.rsplit("/api/", 1)[0]) is None:
            raise httpx.ConnectError("tắt")
        if url.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[0.1, 0.2]] * len(json["input"])})
        return httpx.Response(200, json=OK)

    monkeypatch.setattr(httpx, "get", get)
    monkeypatch.setattr(httpx, "post", post)
    return calls


def test_options_follow_settings(monkeypatch):
    monkeypatch.setattr(settings, "AI_NUM_THREAD", None)
    monkeypatch.setattr(settings, "AI_SEED", None)
    opts = options()
    assert opts["num_ctx"] == 8192 and opts["repeat_penalty"] == 1.1
    assert "num_thread" not in opts and "seed" not in opts
    monkeypatch.setattr(settings, "AI_NUM_THREAD", 4)
    monkeypatch.setattr(settings, "AI_SEED", 42)
    assert options(num_predict=10) == opts | {"num_thread": 4, "seed": 42, "num_predict": 10}


def test_think_is_sent_only_when_set(monkeypatch):
    sent = []
    monkeypatch.setattr(
        httpx, "post", lambda url, json, timeout: sent.append(json) or httpx.Response(200, json=OK)
    )
    OllamaClient().chat([], {})
    monkeypatch.setattr(settings, "AI_THINK", False)
    OllamaClient().chat([], {})
    assert "think" not in sent[0] and sent[1]["think"] is False


def test_task_models_override_default(monkeypatch):
    monkeypatch.setattr(settings, "AI_TASK_MODELS", {"explain": "gemma3:4b"})
    assert model_for("explain") == "gemma3:4b"
    assert model_for("behavior") == settings.AI_MODEL


def test_single_host_is_called_directly(monkeypatch):
    calls = _ollama(monkeypatch, {settings.OLLAMA_URL: ["x:latest"]})
    monkeypatch.setattr(ai_client, "_hosts", None)
    c = OllamaClient(model="qwen3:4b-instruct")
    c.chat([], {})
    assert calls == [("POST", f"{settings.OLLAMA_URL}/api/chat")] and c.host == "local"


def test_down_host_is_skipped_and_remembered(monkeypatch, two_hosts):
    calls = _ollama(monkeypatch, {A: ["qwen3:4b-instruct"], B: ["qwen3:4b-instruct"]}, down={A})
    c = OllamaClient(model="qwen3:4b-instruct")
    c.chat([], {})
    assert c.host == "may_ban"
    calls.clear()
    c.chat([], {})  # máy A vừa lỗi: không hỏi lại trong AI_HOST_RECHECK_SEC
    assert calls == [("POST", f"{B}/api/chat")]


def test_host_without_model_is_skipped(monkeypatch, two_hosts):
    _ollama(monkeypatch, {A: ["gemma3:4b"], B: ["qwen3:4b-instruct"]})
    c = OllamaClient(model="qwen3:4b-instruct")
    c.chat([], {})
    assert c.host == "may_ban"


def test_model_missing_everywhere_says_how_to_pull(monkeypatch, two_hosts):
    _ollama(monkeypatch, {A: ["gemma3:4b"], B: None})
    with pytest.raises(AiError, match="ollama pull qwen3:4b-instruct"):
        OllamaClient(model="qwen3:4b-instruct").chat([], {})


def test_all_hosts_down_is_a_clear_error(monkeypatch, two_hosts):
    _ollama(monkeypatch, {A: None, B: None})
    with pytest.raises(AiError, match="Không gọi được Ollama"):
        OllamaClient(model="qwen3:4b-instruct").chat([], {})


def test_embed_returns_one_vector_per_text(monkeypatch, two_hosts):
    monkeypatch.setattr(settings, "AI_EMBED_MODEL", "bge-m3")
    _ollama(monkeypatch, {A: ["bge-m3:latest"], B: None})
    assert OllamaClient().embed(["a", "b"]) == [[0.1, 0.2], [0.1, 0.2]]


def test_embed_wrong_count_is_an_error(monkeypatch):
    monkeypatch.setattr(
        httpx, "post", lambda url, json, timeout: httpx.Response(200, json={"embeddings": []})
    )
    with pytest.raises(AiError):
        OllamaClient().embed(["a"])


# --- Trò chuyện stream (gia sư) -----------------------------------------------------------------


class _Stream:
    """Giả httpx.stream: trả từng dòng NDJSON như Ollama, có thể ngắt giữa chừng."""

    def __init__(self, lines, status=200, break_after=None):
        self.lines, self.status_code, self.break_after = lines, status, break_after
        self.text = "lỗi"

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return b""

    def iter_lines(self):
        import json as _json

        for i, line in enumerate(self.lines):
            if self.break_after is not None and i == self.break_after:
                raise httpx.ReadError("đứt")
            yield _json.dumps(line)


def _chunks(*pieces, done_reason="stop"):
    return [{"message": {"content": p}, "done": False} for p in pieces] + [
        {"done": True, "done_reason": done_reason, "prompt_eval_count": 50, "eval_count": 3}
    ]


def test_chat_stream_yields_pieces_and_sends_tutor_options(monkeypatch):
    seen = {}

    def stream(method, url, json, timeout):
        seen.update(url=url, body=json)
        return _Stream(_chunks("Xin ", "chào", "!", done_reason="length"))

    monkeypatch.setattr(ai_client.httpx, "stream", stream)
    c = OllamaClient(url=A)
    out = list(c.chat_stream([{"role": "user", "content": "hi"}], num_predict=99, temperature=0.3))
    assert out == ["Xin ", "chào", "!"]
    assert seen["url"] == f"{A}/api/chat" and seen["body"]["stream"] is True
    assert "format" not in seen["body"]  # trò chuyện tự do, không ép JSON
    assert seen["body"]["options"]["num_predict"] == 99
    assert seen["body"]["options"]["temperature"] == 0.3
    assert (c.last.prompt_tokens, c.last.output_tokens, c.last.truncated) == (50, 3, True)


def test_chat_stream_fails_over_before_first_piece_only(monkeypatch, two_hosts):
    _ollama(monkeypatch, {A: ["qwen3:4b-instruct"], B: ["qwen3:4b-instruct"]})
    calls = []

    def stream(method, url, json, timeout):
        calls.append(url)
        if url.startswith(A):
            raise httpx.ConnectError("tắt")
        return _Stream(_chunks("ok"))

    monkeypatch.setattr(ai_client.httpx, "stream", stream)
    c = OllamaClient()
    assert list(c.chat_stream([])) == ["ok"] and c.host == "may_ban"
    assert [u.split("/api")[0] for u in calls] == [A, B]

    # đã nhận chữ rồi mới đứt: báo lỗi, không hỏi máy khác (tránh trả lời hai lần)
    calls.clear()
    monkeypatch.setattr(ai_client, "_hosts", None)
    monkeypatch.setattr(
        ai_client.httpx,
        "stream",
        lambda *a, **k: (calls.append(1), _Stream(_chunks("a", "b"), break_after=1))[1],
    )
    got = []
    with pytest.raises(AiError, match="Mất kết nối"):
        for p in OllamaClient().chat_stream([]):
            got.append(p)
    assert got == ["a"] and len(calls) == 1


def test_chat_stream_reports_ollama_error_line(monkeypatch):
    monkeypatch.setattr(
        ai_client.httpx, "stream", lambda *a, **k: _Stream([{"error": "model not found"}])
    )
    with pytest.raises(AiError, match="model not found"):
        list(OllamaClient(url=A).chat_stream([]))
