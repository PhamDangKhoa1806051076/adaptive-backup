"""Chấm AI phân tích hành vi trên 9 học viên mẫu: AI có nhận ra đúng kiểu học của từng người không.

Chạy từ thư mục backend/, sau scripts.simulate_learners, khi Ollama đang chạy và backend đang TẮT
(để luồng nền của backend không tranh việc):

    python -m scripts.eval_ai                                  # model trong AI_MODEL
    python -m scripts.eval_ai --models qwen2.5:7b qwen2.5:3b   # so sánh nhiều model
    python -m scripts.eval_ai --only doanmo bodo

Mỗi lần chạy ghi ai_runs (trigger "eval") và nhận định như khi chạy thật, nên sau khi chấm có thể
đăng nhập tài khoản sim-* để xem. Báo cáo chi tiết (cả câu chữ AI viết) ghi vào --out.
"""

import argparse
import json
from datetime import datetime
from pathlib import Path
from statistics import mean

from sqlalchemy import delete, select

from app.core.config import settings
from app.core.db import SessionLocal
from app.models.ai import AiRun
from app.models.content import Course
from app.models.user import User
from app.modules.ai.client import AiError, OllamaClient
from app.modules.ai.runner import execute
from scripts.simulate_learners import EMAIL, PERSONAS

# Kiểu học -> (loại nhận định bắt buộc phải có, loại có thêm cũng chấp nhận được)
# "insufficient": phải báo chưa đủ dữ liệu, không gọi AI
EXPECTED: dict[str, tuple[set[str], set[str]] | str] = {
    "vung": (set(), set()),
    "doanmo": ({"guessing"}, {"rushing"}),
    "saikhainiem": (set(), set()),  # yếu kiến thức, không phải hành vi
    "bodo": ({"abandoning", "skipping_video"}, {"distracted", "irregular"}),
    "xaonhang": ({"distracted", "irregular"}, set()),
    "chamchac": ({"slow_pace"}, set()),
    "tienbo": (set(), set()),
    "moi": "insufficient",
    "bohoc": ({"inactive"}, {"irregular", "cramming"}),
    "hocdon": ({"irregular"}, {"cramming"}),
    "tuavideo": ({"skipping_video"}, set()),
}
assert set(EXPECTED) == {p.key for p in PERSONAS}


def judge(key: str, run: AiRun) -> tuple[bool, str]:
    exp = EXPECTED[key]
    insufficient = bool((run.output or {}).get("insufficient_data"))
    if exp == "insufficient":
        return (
            insufficient,
            "báo chưa đủ dữ liệu" if insufficient else "lẽ ra phải báo thiếu dữ liệu",
        )
    if insufficient:
        return False, "báo thiếu dữ liệu sai"
    if run.status not in ("ok", "fixed"):
        return False, "AI lỗi"
    found = {i["kind"] for i in run.output["result"]["insights"]}
    required, allowed = exp
    missing, extra = required - found, found - required - allowed
    notes = []
    if missing:
        notes.append("thiếu " + ", ".join(sorted(missing)))
    if extra:
        notes.append("thừa " + ", ".join(sorted(extra)))
    return not notes, "; ".join(notes) or "đúng"


def warm_up(client: OllamaClient) -> None:
    """Nạp model vào card trước để thời gian đo không tính lần nạp."""
    client.chat([{"role": "user", "content": "Trả lời {}"}], {"type": "object"})


def evaluate(model: str, course: Course, keys: list[str]) -> list[dict]:
    client = OllamaClient(model=model)
    print(f"\n== {model} ==")
    try:
        warm_up(client)
    except AiError as e:
        raise SystemExit(f"{e}\nKiểm tra Ollama đang chạy và đã `ollama pull {model}`.") from e
    rows = []
    with SessionLocal() as db:
        for key in keys:
            user = db.scalar(select(User).where(User.email == EMAIL.format(key=key)))
            if user is None:
                raise SystemExit("Chưa có học viên mẫu. Chạy python -m scripts.simulate_learners")
            running = select(AiRun).where(
                AiRun.user_id == user.id, AiRun.task == "behavior", AiRun.status == "running"
            )
            if db.scalar(running) is not None:
                raise SystemExit("Backend đang chạy việc AI. Tắt backend rồi chấm lại.")
            # Việc đang chờ của học viên mẫu nhường chỗ cho lần chấm
            db.execute(
                delete(AiRun).where(
                    AiRun.user_id == user.id, AiRun.task == "behavior", AiRun.status == "queued"
                )
            )
            run = AiRun(
                user_id=user.id,
                course_id=course.id,
                task="behavior",
                trigger="eval",
                status="running",
                started_at=datetime.now().astimezone(),
            )
            db.add(run)
            db.commit()
            execute(db, run, client=client)
            ok, note = judge(key, run)
            result = (run.output or {}).get("result") or {}
            found = [i["kind"] for i in result.get("insights", [])]
            rows.append(
                {
                    "persona": key,
                    "pass": ok,
                    "note": note,
                    "status": run.status,
                    "retries": run.retries,
                    "seconds": round((run.latency_ms or 0) / 1000, 1),
                    "found": found,
                    "summary": result.get("summary"),
                    "insights": result.get("insights", []),
                    "tokens": (run.output or {}).get("tokens"),
                    "errors": run.errors,
                    "run_id": run.id,
                }
            )
            mark = "ĐẠT " if ok else "SAI "
            print(
                f"{mark} {key:<12} {run.status:<9} sửa {run.retries}  "
                f"{rows[-1]['seconds']:>5}s  {', '.join(found) or '-':<40} {note}"
            )
    called = [r for r in rows if r["status"] != "ok" or r["insights"] or r["summary"]]
    print(
        f"-- {model}: đạt {sum(r['pass'] for r in rows)}/{len(rows)}; "
        f"đúng mẫu ngay lần đầu {sum(r['status'] == 'ok' and r['retries'] == 0 for r in called)}"
        f"/{len(called)}, phải sửa {sum(r['status'] == 'fixed' for r in rows)}, "
        f"lỗi {sum(r['status'] == 'failed' for r in rows)}; "
        f"trung bình {mean(r['seconds'] for r in called) if called else 0:.1f}s mỗi lần"
    )
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--course", default="toeic")
    parser.add_argument("--models", nargs="+", default=[settings.AI_MODEL])
    parser.add_argument("--only", nargs="+", choices=list(EXPECTED), help="chỉ chấm các kiểu này")
    parser.add_argument("--out", type=Path, default=Path("../data/ai_eval"))
    args = parser.parse_args()

    with SessionLocal() as db:
        course = db.scalar(select(Course).where(Course.code == args.course))
    if course is None:
        raise SystemExit(f"Chưa có khóa '{args.course}'.")
    keys = args.only or list(EXPECTED)
    report = {m: evaluate(m, course, keys) for m in args.models}

    args.out.mkdir(parents=True, exist_ok=True)
    path = args.out / f"behavior-{datetime.now():%Y%m%d-%H%M}.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str), "utf-8")
    print(f"\nBáo cáo chi tiết: {path}")


if __name__ == "__main__":
    main()
