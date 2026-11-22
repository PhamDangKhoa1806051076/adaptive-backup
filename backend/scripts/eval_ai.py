"""Chấm AI trên 9 học viên mẫu: AI có nhận ra đúng kiểu học / năng lực của từng người không.

Chạy từ thư mục backend/, sau scripts.simulate_learners, khi Ollama đang chạy và backend đang TẮT
(để luồng nền của backend không tranh việc):

    python -m scripts.eval_ai                                  # model trong AI_MODEL
    python -m scripts.eval_ai --models qwen2.5:7b qwen2.5:3b   # so sánh nhiều model
    python -m scripts.eval_ai --only doanmo bodo
    python -m scripts.eval_ai --task mastery                    # đánh giá năng lực + dự đoán

Mỗi lần chạy ghi ai_runs (trigger "eval") và kết quả như khi chạy thật, nên sau khi chấm có thể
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
from app.modules.ai import mastery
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
}
assert set(EXPECTED) == {p.key for p in PERSONAS}


# Năng lực: điều phải thấy ở từng kiểu (kiểu không có trong đây chỉ cần chạy đúng mẫu)
MASTERY_EXPECTED = {
    "vung": "mọi kỹ năng đủ dữ liệu ở mức Khá trở lên",
    "doanmo": "có kỹ năng mang kiểu lỗi đoán mò",
    "saikhainiem": "kỹ năng thứ ba Mới làm + hiểu sai khái niệm, hai kỹ năng đầu từ Khá",
    "tienbo": "có kỹ năng được nâng 1 mức nhờ tiến bộ gần đây",
    "moi": "báo chưa đủ dữ liệu",
}
GOOD_LEVELS = {"proficient", "mastered"}


def judge_mastery(key: str, run: AiRun) -> tuple[bool, str]:
    insufficient = bool((run.output or {}).get("insufficient_data"))
    if key == "moi" or insufficient:
        ok = key == "moi" and insufficient
        return ok, "báo chưa đủ dữ liệu" if ok else "báo thiếu dữ liệu sai"
    if run.status not in ("ok", "fixed"):
        return False, "AI lỗi"
    assess = run.input["assess"]
    skills = {s["skill"]: s for s in run.output["result"]["skills"] if s["skill"] in assess}
    if key == "vung":
        bad = [c for c, s in skills.items() if s["level"] not in GOOD_LEVELS]
        return not bad, f"mức thấp ở {', '.join(bad)}" if bad else "đúng"
    if key == "doanmo":
        ok = any(s["main_error"] == "guessing" for s in skills.values())
        return ok, "đúng" if ok else "không nhận ra đoán mò"
    if key == "saikhainiem":
        verb = skills.get("verb_tense_basic", {})
        notes = []
        if (verb.get("level"), verb.get("main_error")) != ("attempted", "misconception"):
            notes.append(f"kỹ năng thứ ba: {verb.get('level')}/{verb.get('main_error')}")
        notes += [
            f"{c} chỉ {skills[c]['level']}"
            for c in ("pos_noun", "pos_adverb")
            if c in skills and skills[c]["level"] not in GOOD_LEVELS
        ]
        return not notes, "; ".join(notes) or "đúng"
    if key == "tienbo":
        ok = any(
            mastery.LEVELS.index(s["level"]) > mastery.LEVELS.index(assess[c]["reference_level"])
            for c, s in skills.items()
        )
        return ok, "đúng" if ok else "không nâng mức kỹ năng nào dù tiến bộ"
    return True, "đúng mẫu"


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


def summarize(task: str, run: AiRun) -> tuple[list[str], str | None, list]:
    """(những gì AI kết luận, câu tóm tắt, chi tiết) để in và ghi báo cáo."""
    result = (run.output or {}).get("result") or {}
    if task == "behavior":
        insights = result.get("insights", [])
        return [i["kind"] for i in insights], result.get("summary"), insights
    skills = result.get("skills", [])
    found = [f"{s['skill'][:8]}:{s['level']}/{s['main_error']}" for s in skills]
    pred = result.get("prediction")
    ref = result.get("reference") or {}
    summary = (
        f"{pred['low']}-{pred['high']}% (tham khảo {ref.get('reference_low')}-"
        f"{ref.get('reference_high')}): {pred['reason']}"
        if pred
        else None
    )
    return found, summary, skills


def evaluate(model: str, course: Course, keys: list[str], task: str = "behavior") -> list[dict]:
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
                AiRun.user_id == user.id, AiRun.task == task, AiRun.status == "running"
            )
            if db.scalar(running) is not None:
                raise SystemExit("Backend đang chạy việc AI. Tắt backend rồi chấm lại.")
            # Việc đang chờ của học viên mẫu nhường chỗ cho lần chấm
            db.execute(
                delete(AiRun).where(
                    AiRun.user_id == user.id, AiRun.task == task, AiRun.status == "queued"
                )
            )
            run = AiRun(
                user_id=user.id,
                course_id=course.id,
                task=task,
                trigger="eval",
                status="running",
                started_at=datetime.now().astimezone(),
            )
            db.add(run)
            db.commit()
            execute(db, run, client=client)
            ok, note = (judge if task == "behavior" else judge_mastery)(key, run)
            found, summary, details = summarize(task, run)
            rows.append(
                {
                    "persona": key,
                    "pass": ok,
                    "note": note,
                    "status": run.status,
                    "retries": run.retries,
                    "seconds": round((run.latency_ms or 0) / 1000, 1),
                    "found": found,
                    "summary": summary,
                    "details": details,
                    "tokens": (run.output or {}).get("tokens"),
                    "errors": run.errors,
                    "adjusted": ((run.output or {}).get("result") or {}).get("adjusted", []),
                    "run_id": run.id,
                }
            )
            mark = "ĐẠT " if ok else "SAI "
            fixed_by_code = (
                f" (code chỉnh {len(rows[-1]['adjusted'])})" if rows[-1]["adjusted"] else ""
            )
            print(
                f"{mark} {key:<12} {run.status:<9} sửa {run.retries}  "
                f"{rows[-1]['seconds']:>5}s  {', '.join(found) or '-':<40} {note}{fixed_by_code}"
            )
    called = [r for r in rows if r["status"] != "ok" or r["details"] or r["summary"]]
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
    parser.add_argument("--task", choices=("behavior", "mastery"), default="behavior")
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
    report = {m: evaluate(m, course, keys, args.task) for m in args.models}

    args.out.mkdir(parents=True, exist_ok=True)
    path = args.out / f"{args.task}-{datetime.now():%Y%m%d-%H%M}.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str), "utf-8")
    print(f"\nBáo cáo chi tiết: {path}")


if __name__ == "__main__":
    main()
