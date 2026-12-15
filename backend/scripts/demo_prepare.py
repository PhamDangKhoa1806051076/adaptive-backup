"""Chuẩn bị máy demo bằng một lệnh: database, dữ liệu, 8 tài khoản demo và toàn bộ kết quả AI.

Chạy từ thư mục backend/ (Postgres đang chạy, đã có backend/.env; nên TẮT backend trong lúc chạy):

    python -m scripts.demo_prepare              # làm tất cả, AI thật theo backend/.env
    python -m scripts.demo_prepare --no-ai      # chỉ dựng dữ liệu và tài khoản (ma trận xem ngay)
    python -m scripts.demo_prepare --keep       # giữ tài khoản demo đã có, chỉ chạy lại phần AI

Các bước:
1. Kiểm tra database, nâng cấp bảng (alembic upgrade head), nạp khóa học (seed, không sinh trùng),
   dựng kho tri thức cho gia sư AI (chỉ nhúng đoạn mới; thiếu bge-m3 thì tìm theo từ khóa).
2. Kiểm tra Ollama có model trong AI_MODEL (AI_PROVIDER=ollama), gọi thử để nạp sẵn model.
3. Tạo lại 8 tài khoản demo với lịch sử học tính tới hôm nay (mật khẩu demo12345):
   demo-moi, demo-httt, demo-backend (Định hướng đa môn), demo-an, demo-binh (TOEIC) và
   demo-nomon, demo-caithien, demo-thieutien (Tư vấn học vụ, có bảng điểm).
4. Chạy ngay mọi việc AI (hành vi → năng lực → lộ trình) của 3 tài khoản Định hướng, làm nóng lời
   khuyên cố vấn cấp ngành, rồi tới 2 tài khoản TOEIC. In thời gian từng việc.

Máy GPU mất khoảng 10-20 phút cho cả 4 bước; máy chỉ có CPU có thể hơn 1 tiếng.
"""

import argparse
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
from alembic import command
from alembic.config import Config
from sqlalchemy import func, select, text
from sqlalchemy.exc import OperationalError

from app.core.config import settings
from app.core.db import SessionLocal, engine
from app.models.ai import AiRun
from app.models.content import Course
from app.models.user import User
from app.modules.ai.client import options
from app.modules.ai.queue import requeue_interrupted, worker_lock
from app.modules.ai.worker import run_one
from scripts import build_knowledge, demo_accounts, demo_advising, demo_tracks
from scripts.seed import seed

BACKEND = Path(__file__).resolve().parents[1]
DONE = ("ok", "fixed", "fallback", "failed")


def step(title: str) -> None:
    print(f"\n== {title}", flush=True)


def prepare_db() -> None:
    step("Database")
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except OperationalError as e:
        raise SystemExit(
            "  Không kết nối được Postgres: kiểm tra Postgres đang chạy và DATABASE_URL trong .env."
        ) from e
    command.upgrade(Config(str(BACKEND / "alembic.ini")), "head")
    with SessionLocal() as db:
        seed(db)
        print(f"  {db.scalar(select(func.count(Course.id)))} khóa học", flush=True)
    step("Kho tri thức cho gia sư AI")
    build_knowledge.build(strict=False)


def check_ollama() -> None:
    step(f"Ollama ({settings.OLLAMA_URL}, model {settings.AI_MODEL})")
    url = settings.OLLAMA_URL.rstrip("/")
    try:
        tags = httpx.get(f"{url}/api/tags", timeout=10).json()
    except httpx.HTTPError as e:
        raise SystemExit(f"  Không kết nối được Ollama: {e}. Mở Ollama rồi chạy lại.") from e
    names = {m["name"] for m in tags.get("models", [])}
    wanted = settings.AI_MODEL if ":" in settings.AI_MODEL else f"{settings.AI_MODEL}:latest"
    if wanted not in names:
        raise SystemExit(f"  Chưa có model: chạy `ollama pull {settings.AI_MODEL}` rồi chạy lại.")
    started = time.monotonic()
    body = {
        "model": settings.AI_MODEL,
        "messages": [{"role": "user", "content": "Chào"}],
        "stream": False,
        "keep_alive": settings.AI_KEEP_ALIVE,
        "options": options(num_predict=8),
    }
    httpx.post(f"{url}/api/chat", json=body, timeout=settings.AI_TIMEOUT_SEC).raise_for_status()
    print(f"  đã nạp model sẵn ({time.monotonic() - started:.0f} giây)", flush=True)


def create_accounts() -> None:
    step("Tạo lại 8 tài khoản demo (lịch sử học tính tới hôm nay)")
    today = datetime.now(ZoneInfo(settings.APP_TIMEZONE)).date()
    with SessionLocal() as db:
        users = demo_tracks.create(db, today, 7)
        demo_tracks.report(db, users)
        course = db.scalar(select(Course).where(Course.code == demo_accounts.COURSE))
        created = demo_accounts.create(db, today, 11)
        demo_accounts.report(db, [u for _, u in created], course)
        # 3 tài khoản có bảng điểm cho trang Tư vấn học vụ (không cần AI chạy trước)
        demo_advising.create(db)
        demo_advising.report(db)


def _label(db, run: AiRun) -> str:
    email = db.scalar(select(User.email).where(User.id == run.user_id)) or "?"
    code = db.scalar(select(Course.code).where(Course.id == run.course_id)) or "?"
    return f"{email.split('@')[0]:13} {code:8} {run.task:9}"


def run_queue() -> list[tuple[str, str, float]]:
    """Chạy hết việc AI đang chờ ngay trong tiến trình này (cần backend không giữ quyền chạy AI)."""
    results: list[tuple[str, str, float]] = []
    with worker_lock(engine) as lock:
        if lock is None:
            raise SystemExit(
                "  Backend đang chạy và giữ quyền chạy AI: tắt backend rồi chạy lại lệnh này."
            )
        with SessionLocal() as db:
            requeue_interrupted(db)
            while True:
                left = db.scalar(select(func.count(AiRun.id)).where(AiRun.status == "queued"))
                if not left:
                    break
                started = time.monotonic()
                run = run_one(db)
                if run is None:
                    break
                sec = time.monotonic() - started
                label = _label(db, run)
                results.append((label, run.status, sec))
                print(f"  {label} {run.status:8} {sec:5.0f} giây  (còn {left - 1})", flush=True)
    return results


def queue_tracks() -> None:
    with SessionLocal() as db:
        demo_tracks.queue_ai(db, demo_tracks._users(db))


def queue_toeic() -> None:
    with SessionLocal() as db:
        course = db.scalar(select(Course).where(Course.code == demo_accounts.COURSE))
        emails = [d.email for d in demo_accounts.DEMOS]
        users = db.scalars(select(User).where(User.email.in_(emails))).all()
        demo_accounts.queue_ai(db, list(users), course)


def warm_advice() -> None:
    step("Cố vấn định hướng cấp ngành (3 tài khoản)")
    with SessionLocal() as db:
        demo_tracks.warm_advice(db, demo_tracks._users(db))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--no-ai", action="store_true", help="không chạy phần AI")
    parser.add_argument("--keep", action="store_true", help="giữ tài khoản demo đã có")
    args = parser.parse_args()
    started = time.monotonic()

    prepare_db()
    use_ai = not args.no_ai
    if use_ai and settings.AI_PROVIDER == "ollama":
        check_ollama()
    if not args.keep:
        create_accounts()
    if not use_ai:
        print("\nXong phần dữ liệu (bỏ qua AI).")
        return

    print(f"\nAI: {settings.AI_PROVIDER} · {settings.AI_MODEL}")
    step("Việc AI của 3 tài khoản Định hướng")
    queue_tracks()
    results = run_queue()
    warm_advice()
    step("Việc AI của 2 tài khoản TOEIC")
    queue_toeic()
    results += run_queue()

    bad = [r for r in results if r[1] in ("failed", "fallback")]
    minutes = (time.monotonic() - started) / 60
    step(f"Xong sau {minutes:.0f} phút: {len(results) - len(bad)}/{len(results)} việc AI đạt")
    for label, status, _ in bad:
        print(f"  CẦN XEM: {label} {status} (bấm Phân tích lại trên giao diện để chạy lại)")
    print("Mở backend (uvicorn) và frontend, đăng nhập bằng tài khoản demo, mật khẩu demo12345.")


if __name__ == "__main__":
    main()
