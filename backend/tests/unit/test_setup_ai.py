import json

import httpx

from scripts import setup_ai
from scripts.setup_ai import CPU_MODEL, Measure, advise


def test_gpu_fast_keeps_defaults():
    m = Measure(gpu_ratio=1.0, prompt_tps=900, gen_tps=40, load_sec=5)
    notes, env = advise(m, "qwen2.5:7b", timeout_sec=300)
    assert env == {"AI_PROVIDER": "ollama", "AI_MODEL": "qwen2.5:7b"}
    assert "card đồ họa" in notes[0]


def test_cpu_slow_raises_timeout_and_suggests_small_model():
    m = Measure(gpu_ratio=0.0, prompt_tps=30, gen_tps=5, load_sec=20)
    notes, env = advise(m, "qwen2.5:7b", timeout_sec=300)
    # (3500/30 + 900/5 + 20) * 1.5 = 474 giây -> làm tròn lên 480
    assert env["AI_TIMEOUT_SEC"] == "480"
    assert any(CPU_MODEL in n for n in notes)


def test_small_model_on_cpu_not_told_to_shrink_again():
    m = Measure(gpu_ratio=0.0, prompt_tps=30, gen_tps=5, load_sec=0)
    notes, _ = advise(m, CPU_MODEL, timeout_sec=300)
    assert not any("--model" in n for n in notes)


def test_partial_gpu_is_reported():
    m = Measure(gpu_ratio=0.6, prompt_tps=200, gen_tps=15, load_sec=5)
    notes, _ = advise(m, "qwen2.5:7b", timeout_sec=300)
    assert "60%" in notes[0]


def test_measure_reads_ollama_timings():
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/api/chat":
            body = json.loads(req.content)
            assert body["format"]["required"] == ["tom_tat"]
            return httpx.Response(
                200,
                json={
                    "model": "qwen2.5:7b",
                    "prompt_eval_count": 1000,
                    "prompt_eval_duration": 2e9,
                    "eval_count": 100,
                    "eval_duration": 10e9,
                    "load_duration": 3e9,
                },
            )
        assert req.url.path == "/api/ps"
        return httpx.Response(
            200, json={"models": [{"name": "qwen2.5:7b", "size": 100, "size_vram": 0}]}
        )

    client = httpx.Client(base_url="http://ollama", transport=httpx.MockTransport(handler))
    m = setup_ai.measure(client, "qwen2.5:7b", timeout_sec=10)
    assert m == Measure(gpu_ratio=0.0, prompt_tps=500, gen_tps=10, load_sec=3)
