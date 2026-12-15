"""Kiểm tra Ollama trên máy đang dùng và gợi ý cấu hình AI cho backend/.env.

Máy có card NVIDIA hay chỉ có CPU đều cài Ollama như nhau (Ollama tự nhận card). Phần khác nhau
giữa các máy chỉ là vài dòng trong backend/.env (không đẩy lên GitHub). Chạy từ thư mục backend/:

    python -m scripts.setup_ai                    # kiểm tra model trong AI_MODEL, thiếu thì tải
    python -m scripts.setup_ai --model gemma3:4b  # thử model khác
    python -m scripts.setup_ai --host may_ban     # đo trên máy khác trong AI_HOSTS
    python -m scripts.setup_ai --no-pull          # không tự tải model

Script liệt kê các máy Ollama đã cấu hình (OLLAMA_URL, AI_HOSTS) đang bật hay tắt, gọi thử
model một lần với đúng thông số backend dùng, đo tốc độ, xem model nằm trên card hay CPU, rồi ước
thời gian một lần phân tích hành vi và in các dòng nên ghi vào .env. Sau đó kiểm tra model embedding
của gia sư AI (AI_EMBED_MODEL, mặc định bge-m3), thiếu thì tải, đo thời gian dựng kho tri thức.
"""

import argparse
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path

import httpx

from app.core.config import settings
from app.modules.ai.client import hosts, options

# Cỡ một lần phân tích hành vi thật: prompt ~2,5-3,5k token, trả lời thường dưới 1.200 token
PROMPT_TOKENS_EST = 3500
OUTPUT_TOKENS_EST = 900
SLOW_SEC = 60  # quá chừng này mỗi lần phân tích thì gợi ý cách tăng tốc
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


def physical_cores() -> int | None:
    """Số nhân thật của máy đang chạy script (Linux), None nếu không đọc được."""
    try:
        text = Path("/proc/cpuinfo").read_text()
    except OSError:
        return None
    cores = set()
    for chunk in text.split("\n\n"):
        info = {
            k.strip(): v.strip() for k, _, v in (ln.partition(":") for ln in chunk.splitlines())
        }
        if "core id" in info:
            cores.add((info.get("physical id"), info["core id"]))
    return len(cores) or None


def advise(
    m: Measure, model: str, timeout_sec: int, cores: int | None = None
) -> tuple[list[str], dict[str, str]]:
    """Nhận xét và các dòng .env nên đặt cho máy này. `cores`: số nhân thật nếu model chạy ở
    chính máy này."""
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
        if cores and not settings.AI_NUM_THREAD:
            env["AI_NUM_THREAD"] = str(cores)
    est = estimate_sec(m)
    notes.append(f"Ước một lần phân tích hành vi: ~{est:.0f} giây (chưa tính lần AI phải sửa).")
    need = (est + m.load_sec) * 1.5  # mỗi lần gọi model (kể cả lần đầu phải nạp) có dư 50%
    if need > timeout_sec:
        env["AI_TIMEOUT_SEC"] = str(math.ceil(need / 60) * 60)
    if est > SLOW_SEC and m.gpu_ratio < 0.99:
        notes.append(
            "Khá chậm. Muốn nhanh hơn: nhờ máy có card qua AI_HOSTS (README mục 3) hoặc thử "
            "model nhỏ hơn bằng --model."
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
        "options": options(num_predict=200),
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


KNOWLEDGE_CHUNKS_EST = 1000  # số đoạn của 8 khóa hiện có


def check_embed(client: httpx.Client, pull: bool) -> None:
    """Model embedding cho gia sư AI: có chưa, nhúng nhanh cỡ nào."""
    model = settings.AI_EMBED_MODEL
    print(f"\nModel embedding cho gia sư AI: {model}")
    if settings.AI_EMBED_PROVIDER != "ollama":
        print(f"  Bỏ qua vì AI_EMBED_PROVIDER={settings.AI_EMBED_PROVIDER}.")
        return
    if not ensure_model(client, model, pull=pull):
        print("  Chưa có thì gia sư vẫn chạy nhưng chỉ tìm đoạn trích theo từ khóa.")
        return
    texts = [FILLER * 3] * 8
    try:
        r = client.post(
            "/api/embed",
            json={"model": model, "input": texts, "keep_alive": settings.AI_KEEP_ALIVE},
            timeout=max(settings.AI_TIMEOUT_SEC, 600),
        ).raise_for_status()
        data = r.json()
        sec = (data.get("total_duration", 0) - data.get("load_duration", 0)) / 1e9 / len(texts)
    except (httpx.HTTPError, ValueError, ZeroDivisionError) as e:
        print(f"  Nhúng thử lỗi: {e}")
        return
    print(
        f"  {sec:.2f} giây mỗi đoạn: dựng kho lần đầu (~{KNOWLEDGE_CHUNKS_EST} đoạn) mất khoảng "
        f"{max(1, round(sec * KNOWLEDGE_CHUNKS_EST / 60))} phút. Backend tự dựng khi khởi động, "
        "hoặc chạy: python -m scripts.build_knowledge"
    )


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--model", default=settings.AI_MODEL)
    p.add_argument("--host", help="tên máy trong AI_HOSTS (mặc định: máy đầu tiên đang bật)")
    p.add_argument("--no-pull", action="store_true", help="không tự tải model còn thiếu")
    args = p.parse_args()

    if settings.AI_PROVIDER == "fake":
        print("Đang đặt AI_PROVIDER=fake (AI giả). Xóa dòng đó trong .env để dùng Ollama.")
    urls = hosts().urls
    if args.host and args.host not in urls:
        print(f"Không có máy '{args.host}'. Các máy: {', '.join(urls)}")
        return 1
    up = []
    for name, url in urls.items():
        try:
            version = httpx.get(f"{url}/api/version", timeout=5).json()["version"]
            up.append(name)
            print(f"[bật] {name}: Ollama {version} ở {url}")
        except (httpx.HTTPError, ValueError, KeyError):
            print(f"[tắt] {name}: không gọi được {url}")
    target = args.host or (up[0] if up else None)
    if target is None or target not in up:
        print(INSTALL_HINT.format(url=urls[target or "local"]))
        return 1
    url = urls[target]
    local = url.split("//")[-1].split(":")[0] in ("127.0.0.1", "localhost")
    with httpx.Client(base_url=url, timeout=10) as client:
        print(f"\nĐo trên máy {target} ({url}):")
        if not ensure_model(client, args.model, pull=not args.no_pull):
            return 1
        print("Gọi thử model (lần đầu phải nạp model, có thể mất một lúc)...")
        timeout = max(settings.AI_TIMEOUT_SEC, 600)
        try:
            m = measure(client, args.model, timeout)
        except (httpx.HTTPError, KeyError, ZeroDivisionError) as e:
            print(f"Gọi thử lỗi: {e}")
            return 1
        check_embed(client, pull=not args.no_pull)

    print(f"  Nạp model: {m.load_sec:.0f} giây")
    print(f"  Đọc prompt: {m.prompt_tps:.0f} token/giây, viết trả lời: {m.gen_tps:.1f} token/giây")
    cores = physical_cores() if local else None
    notes, env = advise(m, args.model, settings.AI_TIMEOUT_SEC, cores)
    for n in notes:
        print(f"- {n}")
    print("\nGhi các dòng sau vào backend/.env (dòng nào đã có thì sửa lại):")
    for k, v in env.items():
        print(f"{k}={v}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
