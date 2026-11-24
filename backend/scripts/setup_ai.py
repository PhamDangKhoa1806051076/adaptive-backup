"""Kiểm tra Ollama trên máy đang dùng và gợi ý cấu hình AI cho backend/.env.

Máy có card NVIDIA hay chỉ có CPU đều cài Ollama như nhau (Ollama tự nhận card). Phần khác nhau
giữa các máy chỉ là vài dòng trong backend/.env (không đẩy lên GitHub). Chạy từ thư mục backend/:

    python -m scripts.setup_ai                    # kiểm tra model trong AI_MODEL, thiếu thì tải
    python -m scripts.setup_ai --model qwen2.5:3b # thử model khác
    python -m scripts.setup_ai --no-pull          # không tự tải model

Script gọi thử model một lần, đo tốc độ, xem model nằm trên card hay CPU, rồi ước thời gian một
lần phân tích hành vi và in các dòng nên ghi vào .env.
"""

import argparse
import json
import math
import sys
from dataclasses import dataclass

import httpx

from app.core.config import settings

# Cỡ một lần phân tích hành vi thật: prompt ~2,5-3,5k token, trả lời thường dưới 1.200 token
PROMPT_TOKENS_EST = 3500
OUTPUT_TOKENS_EST = 900
CPU_MODEL = "qwen2.5:3b"
SLOW_SEC = 60  # quá chừng này mỗi lần phân tích thì gợi ý model nhỏ hơn
INSTALL_HINT = """Chưa gọi được Ollama ở {url}.
  - Linux:   curl -fsSL https://ollama.com/install.sh | sh
  - Windows/macOS: tải ở https://ollama.com/download rồi mở ứng dụng Ollama
  Cài xong kiểm tra: curl {url}  (phải in ra "Ollama is running")
  Nếu Ollama chạy ở địa chỉ khác, ghi OLLAMA_URL=... vào backend/.env"""

# Đoạn chữ lặp lại để prompt thử đủ dài, đo được tốc độ đọc prompt gần với khi chạy thật
FILLER = (
    "Trong 7 ngày qua học viên học 5 buổi, làm 42 câu, đúng 27 câu. Thời gian trung bình mỗi câu "
    "là 38 giây, có 6 câu trả lời dưới 3 giây. Kỹ năng ngữ pháp đúng 70%, đọc hiểu đúng 55%. "
)


@dataclass
class Measure:
    gpu_ratio: float  # phần model nằm trên card (0 = chạy hoàn toàn bằng CPU)
    prompt_tps: float  # token/giây khi đọc prompt
    gen_tps: float  # token/giây khi viết trả lời
    load_sec: float  # thời gian nạp model lần đầu


def estimate_sec(m: Measure) -> float:
    """Ước thời gian một lần phân tích hành vi (chưa tính lần AI phải sửa)."""
    return PROMPT_TOKENS_EST / m.prompt_tps + OUTPUT_TOKENS_EST / m.gen_tps


def advise(m: Measure, model: str, timeout_sec: int) -> tuple[list[str], dict[str, str]]:
    """Nhận xét và các dòng .env nên đặt cho máy này."""
    notes: list[str] = []
    env = {"AI_PROVIDER": "ollama", "AI_MODEL": model}
    if m.gpu_ratio >= 0.99:
        notes.append("Model chạy hoàn toàn trên card đồ họa.")
    elif m.gpu_ratio > 0:
        notes.append(
            f"Chỉ {m.gpu_ratio:.0%} model nằm trên card, phần còn lại chạy CPU nên chậm. "
            "Card thiếu bộ nhớ: giảm AI_NUM_CTX (vd 4096) hoặc dùng model nhỏ hơn."
        )
    else:
        notes.append(
            "Model chạy bằng CPU. Nếu máy có card NVIDIA, kiểm tra `nvidia-smi` và "
            "`journalctl -u ollama` xem Ollama có nhận card không."
        )
    est = estimate_sec(m)
    notes.append(f"Ước một lần phân tích hành vi: ~{est:.0f} giây (chưa tính lần AI phải sửa).")
    need = (est + m.load_sec) * 1.5  # mỗi lần gọi model (kể cả lần đầu phải nạp) có dư 50%
    if need > timeout_sec:
        env["AI_TIMEOUT_SEC"] = str(math.ceil(need / 60) * 60)
    if est > SLOW_SEC and m.gpu_ratio < 0.99 and model != CPU_MODEL:
        notes.append(
            f"Chậm cho việc phát triển hằng ngày. Có thể dùng {CPU_MODEL} (nhẹ, nhanh hơn, "
            f"kém chính xác hơn): python -m scripts.setup_ai --model {CPU_MODEL}. "
            "Kết quả chấm AI chính thức nên chạy trên máy có card với model mặc định."
        )
    return notes, env


def ensure_model(client: httpx.Client, model: str, pull: bool) -> bool:
    names = {t["name"] for t in client.get("/api/tags").json().get("models", [])}
    full = model if ":" in model else f"{model}:latest"
    if full in names:
        print(f"Đã có model {model}.")
        return True
    if not pull:
        print(f"Chưa có model {model}. Tải bằng: ollama pull {model}")
        return False
    print(f"Đang tải {model} (vài GB, chỉ tải một lần)...")
    with client.stream("POST", "/api/pull", json={"model": model}, timeout=None) as r:
        for line in r.iter_lines():
            if not line:
                continue
            msg = json.loads(line)
            if "error" in msg:
                print(f"\nTải lỗi: {msg['error']}")
                return False
            done, total = msg.get("completed"), msg.get("total")
            pct = f" {done / total:.0%}" if done and total else ""
            print(f"\r  {msg.get('status', '')}{pct}".ljust(60), end="", flush=True)
    print()
    return True


def measure(client: httpx.Client, model: str, timeout_sec: int) -> Measure:
    schema = {
        "type": "object",
        "properties": {"tom_tat": {"type": "string"}},
        "required": ["tom_tat"],
    }
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": "Bạn là trợ lý phân tích học tập. Trả lời bằng JSON."},
            {"role": "user", "content": FILLER * 25 + "\nTóm tắt tình hình học viên trong 5 câu."},
        ],
        "format": schema,
        "stream": False,
        "keep_alive": settings.AI_KEEP_ALIVE,
        "options": {"temperature": 0, "num_ctx": settings.AI_NUM_CTX, "num_predict": 200},
    }
    data = client.post("/api/chat", json=body, timeout=timeout_sec).raise_for_status().json()
    ps = client.get("/api/ps").json().get("models", [])
    loaded = next((p for p in ps if p.get("name") == data.get("model")), ps[0] if ps else {})
    size = loaded.get("size") or 0
    return Measure(
        gpu_ratio=(loaded.get("size_vram", 0) / size) if size else 0.0,
        prompt_tps=data["prompt_eval_count"] / (data["prompt_eval_duration"] / 1e9),
        gen_tps=data["eval_count"] / (data["eval_duration"] / 1e9),
        load_sec=data.get("load_duration", 0) / 1e9,
    )


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--model", default=settings.AI_MODEL)
    p.add_argument("--no-pull", action="store_true", help="không tự tải model còn thiếu")
    args = p.parse_args()

    if settings.AI_PROVIDER == "fake":
        print("Đang đặt AI_PROVIDER=fake (AI giả). Xóa dòng đó trong .env để dùng Ollama.")
    url = settings.OLLAMA_URL.rstrip("/")
    with httpx.Client(base_url=url, timeout=10) as client:
        try:
            version = client.get("/api/version").json()["version"]
        except (httpx.HTTPError, ValueError, KeyError):
            print(INSTALL_HINT.format(url=url))
            return 1
        print(f"Ollama {version} đang chạy ở {url}.")
        if not ensure_model(client, args.model, pull=not args.no_pull):
            return 1
        print("Gọi thử model (lần đầu phải nạp model, có thể mất một lúc)...")
        timeout = max(settings.AI_TIMEOUT_SEC, 600)
        try:
            m = measure(client, args.model, timeout)
        except (httpx.HTTPError, KeyError, ZeroDivisionError) as e:
            print(f"Gọi thử lỗi: {e}")
            return 1

    print(f"  Nạp model: {m.load_sec:.0f} giây")
    print(f"  Đọc prompt: {m.prompt_tps:.0f} token/giây, viết trả lời: {m.gen_tps:.1f} token/giây")
    notes, env = advise(m, args.model, settings.AI_TIMEOUT_SEC)
    for n in notes:
        print(f"- {n}")
    print("\nGhi các dòng sau vào backend/.env (dòng nào đã có thì sửa lại):")
    for k, v in env.items():
        print(f"{k}={v}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
