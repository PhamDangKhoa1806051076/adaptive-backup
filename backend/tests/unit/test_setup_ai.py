import json

import httpx

from scripts import setup_ai
from scripts.setup_ai import Measure, advise


def test_gpu_fast_keeps_defaults():
    m = Measure(gpu_ratio=1.0, prompt_tps=900, gen_tps=40, load_sec=5)
    notes, env = advise(m, "qwen3:4b-instruct", timeout_sec=300, cores=4)
    assert env == {"AI_PROVIDER": "ollama", "AI_MODEL": "qwen3:4b-instruct"}
    assert "card đồ họa" in notes[0]


def test_cpu_slow_raises_timeout_sets_threads_and_suggests_speedup():
    m = Measure(gpu_ratio=0.0, prompt_tps=30, gen_tps=5, load_sec=20)
    notes, env = advise(m, "qwen3:4b-instruct", timeout_sec=300, cores=4)
    # (3500/30 + 900/5 + 20) * 1.5 = 474 giây -> làm tròn lên 480
    assert env["AI_TIMEOUT_SEC"] == "480"
    assert env["AI_NUM_THREAD"] == "4"
    assert any("AI_HOSTS" in n for n in notes)


def test_remote_cpu_host_gets_no_thread_hint():
    m = Measure(gpu_ratio=0.0, prompt_tps=30, gen_tps=5, load_sec=0)
    _, env = advise(m, "qwen3:4b-instruct", timeout_sec=300, cores=None)
    assert "AI_NUM_THREAD" not in env


def test_partial_gpu_is_reported():
    m = Measure(gpu_ratio=0.6, prompt_tps=200, gen_tps=15, load_sec=5)
    notes, _ = advise(m, "qwen2.5:7b", timeout_sec=300)
    assert "60%" in notes[0]


def test_measure_uses_backend_options_and_reads_timings():
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/api/chat":
            body = json.loads(req.content)
            assert body["format"]["required"] == ["tom_tat"]
            assert body["options"]["num_ctx"] == 8192 and body["options"]["num_predict"] == 200
            return httpx.Response(
                200,
                json={
                    "model": "qwen3:4b-instruct",
                    "prompt_eval_count": 1000,
                    "prompt_eval_duration": 2e9,
                    "eval_count": 100,
                    "eval_duration": 10e9,
                    "load_duration": 3e9,
                },
            )
        assert req.url.path == "/api/ps"
        return httpx.Response(
            200, json={"models": [{"name": "qwen3:4b-instruct", "size": 100, "size_vram": 0}]}
        )

    client = httpx.Client(base_url="http://ollama", transport=httpx.MockTransport(handler))
    m = setup_ai.measure(client, "qwen3:4b-instruct", timeout_sec=10)
    assert m == Measure(gpu_ratio=0.0, prompt_tps=500, gen_tps=10, load_sec=3)
