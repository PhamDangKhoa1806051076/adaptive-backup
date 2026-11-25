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
