"""Chấm AI phân tích hành vi trên các học viên mẫu: giữ đúng vấn đề thật, bác đúng ca biên.

Chạy từ thư mục backend/, sau scripts.simulate_learners (thêm --edge để có ca biên), khi Ollama
đang chạy và backend đang TẮT (để luồng nền của backend không tranh việc):

    python -m scripts.eval_ai                                  # model trong AI_MODEL
    python -m scripts.eval_ai --models qwen2.5:7b qwen2.5:3b   # so sánh nhiều model
    python -m scripts.eval_ai --compare-rules                  # so AI với chỉ dùng luật
    python -m scripts.eval_ai --repeat 3                       # đo độ ổn định khi chạy lặp
    python -m scripts.eval_ai --only doanmo bodo
    python -m scripts.eval_ai --fake                           # AI giả, chỉ để thử script

Mỗi lần chạy ghi ai_runs (trigger "eval") và nhận định như khi chạy thật, nên sau khi chấm có thể
đăng nhập tài khoản sim-* để xem. Báo cáo chi tiết (cả câu chữ AI viết) ghi vào --out.

Học viên mẫu do nhóm tự dựng và ngưỡng đã chỉnh theo chúng: điểm cao cho thấy AI làm đúng ý thiết
kế, chưa chứng minh đúng với người thật. Nên chấm thêm với --seed khác khi tạo học viên mẫu, và cần
bộ hồ sơ do người gán nhãn.
"""

import argparse
import json
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from statistics import mean

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal, engine
from app.models.ai import AiRun
from app.models.content import Course
from app.models.user import User
from app.modules.ai import behavior
from app.modules.ai.client import AiError, ChatClient, FakeClient, OllamaClient
from app.modules.ai.queue import worker_lock
from app.modules.ai.runner import execute
from app.modules.ai.service import inactivity_alerts
from scripts.simulate_learners import EDGE_PERSONAS, EMAIL, PERSONAS


@dataclass(frozen=True)
class Expect:
    keep: set[str] = field(default_factory=set)  # phải giữ làm nhận định
    may: set[str] = field(default_factory=set)  # giữ hay bác đều chấp nhận được
    dismiss: set[str] = field(default_factory=set)  # phải bác
    insufficient: bool = False  # phải báo chưa đủ dữ liệu, không gọi AI
    inactive: bool = False  # phải có cảnh báo nghỉ học lâu (code tính)


EXPECTED: dict[str, Expect] = {
    "vung": Expect(),
    "doanmo": Expect({"guessing"}, {"rushing"}),
    "saikhainiem": Expect(),  # yếu kiến thức, không phải hành vi
    "bodo": Expect({"abandoning", "skipping_video"}, {"distracted", "irregular"}),
    "xaonhang": Expect({"distracted", "irregular"}),
    "chamchac": Expect({"slow_pace"}),
    "tienbo": Expect(),
    "moi": Expect(insufficient=True),
    "bohoc": Expect(inactive=True),
    "hocdon": Expect({"cramming"}),
    "tuavideo": Expect({"skipping_video"}),
    # Ca biên
    "nhanhvung": Expect(dismiss={"rushing"}),
    "nuocrut": Expect(dismiss={"cramming"}),
    "voicuoiphien": Expect({"guessing"}, {"rushing"}),
}
EDGE = {p.key for p in EDGE_PERSONAS}
assert set(EXPECTED) == {p.key for p in PERSONAS} | EDGE


def judge(exp: Expect, kept: set[str], dismissed: set[str]) -> list[str]:
    """Những điểm sai; rỗng là đạt."""
    notes = []
    wrong = dismissed & exp.keep
    if wrong:
        notes.append("bác sai " + ", ".join(sorted(wrong)))
    missing = exp.keep - kept - dismissed
    if missing:
        notes.append("thiếu " + ", ".join(sorted(missing)))
    undismissed = exp.dismiss & kept
    if undismissed:
        notes.append("lẽ ra phải bác " + ", ".join(sorted(undismissed)))
    unseen = exp.dismiss - kept - dismissed
    if unseen:
        notes.append("không có tín hiệu để bác " + ", ".join(sorted(unseen)))
    extra = kept - exp.keep - exp.may - exp.dismiss
    if extra:
        notes.append("thừa " + ", ".join(sorted(extra)))
    return notes


def judge_run(db: Session, key: str, user: User, course: Course, run: AiRun | None) -> list[str]:
    exp = EXPECTED[key]
    notes = []
    if exp.inactive != (user.id in inactivity_alerts(db, course.id, [user.id])):
        notes.append("thiếu cảnh báo nghỉ lâu" if exp.inactive else "báo nghỉ lâu sai")
    if run is None:
        return [*notes, "lần chạy bị xóa giữa chừng"]
    insufficient = bool((run.output or {}).get("insufficient_data"))
    if insufficient or exp.insufficient:
        if insufficient != exp.insufficient:
            notes.append("báo thiếu dữ liệu sai" if insufficient else "lẽ ra báo thiếu dữ liệu")
        return notes
    if run.status not in ("ok", "fixed"):
        return [*notes, "AI lỗi"]
    result = run.output["result"]
    kept = {x["kind"] for x in result["insights"]} | set(result["deferred"])
    return notes + judge(exp, kept, {x["kind"] for x in result["dismissed_signals"]})


def judge_rules(key: str, run: AiRun | None) -> list[str] | None:
    """Nếu chỉ dùng luật: mọi tín hiệu đều thành vấn đề. None: chưa đủ dữ liệu."""
    if run is None or not run.input:
        return None
    return judge(EXPECTED[key], {s["kind"] for s in run.input["signals"]}, set())


def evaluate(
    db: Session, client: ChatClient, course: Course, keys: list[str], repeat: int = 1
) -> list[dict]:
    rows = []
    for key in keys:
        user = db.scalar(select(User).where(User.email == EMAIL.format(key=key)))
        if user is None:
            hint = " --edge" if key in EDGE else ""
            raise SystemExit(
                f"Chưa có học viên mẫu '{key}'. Chạy python -m scripts.simulate_learners{hint}"
            )
        for turn in range(repeat):
            # Việc đang chờ của học viên mẫu trong khóa này nhường chỗ cho lần chấm
            db.execute(
                delete(AiRun).where(
                    AiRun.user_id == user.id,
                    AiRun.course_id == course.id,
                    AiRun.task == "behavior",
                    AiRun.status.in_(("queued", "running")),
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
            run = execute(db, run, client=client)
            notes = judge_run(db, key, user, course, run)
            rules = judge_rules(key, run)
            output = (run.output if run else None) or {}
            result = output.get("result") or {}
            found = [i["kind"] for i in result.get("insights", [])]
            dismissed = [i["kind"] for i in result.get("dismissed_signals", [])]
            rows.append(
                {
                    "persona": key,
                    "edge": key in EDGE,
                    "turn": turn,
                    "pass": not notes,
                    "note": "; ".join(notes) or "đúng",
                    "rules_pass": None if rules is None else not rules,
                    "called": bool(run and run.input),
                    "status": run.status if run else "mất",
                    "retries": run.retries if run else 0,
                    "seconds": round(((run.latency_ms if run else 0) or 0) / 1000, 1),
                    "found": found,
                    "dismissed": dismissed,
                    "deferred": result.get("deferred", []),
                    "right_dismissals": len(set(dismissed) & EXPECTED[key].dismiss),
                    "wrong_dismissals": len(set(dismissed) & EXPECTED[key].keep),
                    "blocked": sum(len(e["errors"]) for e in (run.errors if run else None) or []),
                    "tokens": output.get("tokens"),
                    "truncated": output.get("truncated", 0),
                    "context_warning": output.get("context_warning"),
                    "summary": result.get("summary"),
                    "insights": result.get("insights", []),
                    "dismissed_signals": result.get("dismissed_signals", []),
                    "errors": run.errors if run else None,
                    "run_id": run.id if run else None,
                }
            )
            row = rows[-1]
            print(
                f"{'ĐẠT ' if row['pass'] else 'SAI '} {key:<13} {row['status']:<7} "
                f"sửa {row['retries']} {row['seconds']:>6}s  {', '.join(found) or '-':<32} "
                f"bác: {', '.join(dismissed) or '-':<10} {row['note']}"
            )
    return rows


def _score(rows: list[dict], field_name: str) -> str:
    judged = [r for r in rows if r[field_name] is not None]
    return f"{sum(r[field_name] for r in judged)}/{len(judged)}"


def stable(rows: list[dict]) -> str:
    """Số học viên mẫu cho cùng một kết quả ở mọi lần chạy lặp."""
    seen: dict[str, set] = {}
    for r in rows:
        key = (tuple(sorted(r["found"])), tuple(sorted(r["dismissed"])))
        seen.setdefault(r["persona"], set()).add(key)
    return f"{sum(len(v) == 1 for v in seen.values())}/{len(seen)}"


def report(model: str, rows: list[dict], compare_rules: bool, repeat: int) -> None:
    called = [r for r in rows if r["called"]]
    status = Counter(r["status"] for r in called)
    print(
        f"-- {model}: đạt {_score(rows, 'pass')}; đúng mẫu ngay {status['ok']}/{len(called)}, "
        f"phải sửa {status['fixed']}, lỗi {status['failed']}; lỗi bị chặn "
        f"{sum(r['blocked'] for r in rows)}; bác đúng {sum(r['right_dismissals'] for r in rows)}, "
        f"bác sai {sum(r['wrong_dismissals'] for r in rows)}"
    )
    if called:
        prompts = [(r["tokens"] or {}).get("prompt", 0) for r in called]
        outputs = [(r["tokens"] or {}).get("output", 0) for r in called]
        print(
            f"   trung bình {mean(r['seconds'] for r in called):.1f}s, {mean(prompts):.0f} token "
            f"vào, {mean(outputs):.0f} token ra mỗi lần; bị cắt {sum(r['truncated'] for r in rows)}"
            f", sát giới hạn ngữ cảnh {sum(bool(r['context_warning']) for r in rows)}"
        )
    if repeat > 1:
        print(f"   ổn định qua {repeat} lần chạy: {stable(rows)} học viên mẫu")
    if compare_rules:
        print(f"   {'nhóm':<10} {'chỉ luật':>9} {'AI':>9}")
        for name, edge in (("cơ bản", False), ("ca biên", True)):
            group = [r for r in rows if r["edge"] == edge and r["called"]]
            if group:
                ai, rules = _score(group, "pass"), _score(group, "rules_pass")
                print(f"   {name:<10} {rules:>9} {ai:>9}")


def warm_up(client: ChatClient, model: str) -> None:
    """Nạp model vào card trước để thời gian đo không tính lần nạp."""
    try:
        client.chat([{"role": "user", "content": "Trả lời {}"}], {"type": "object"})
    except AiError as e:
        raise SystemExit(f"{e}\nKiểm tra Ollama đang chạy và đã `ollama pull {model}`.") from e


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--course", default="toeic")
    parser.add_argument("--models", nargs="+", default=[settings.AI_MODEL])
    parser.add_argument("--only", nargs="+", choices=list(EXPECTED), help="chỉ chấm các kiểu này")
    parser.add_argument("--edge", action="store_true", help="chấm cả ca biên")
    parser.add_argument("--compare-rules", action="store_true", help="so AI với chỉ dùng luật")
    parser.add_argument("--repeat", type=int, default=1, help="số lần chạy mỗi học viên mẫu")
    parser.add_argument("--fake", action="store_true", help="dùng AI giả (không cần Ollama)")
    parser.add_argument("--out", type=Path, default=Path("../data/ai_eval"))
    args = parser.parse_args()

    base = [p.key for p in PERSONAS]
    keys = args.only or (base + sorted(EDGE) if args.edge else base)
    results = {}
    with worker_lock(engine) as lock, SessionLocal() as db:
        if lock is None:
            raise SystemExit("Backend đang giữ quyền chạy việc AI. Tắt backend rồi chấm lại.")
        course = db.scalar(select(Course).where(Course.code == args.course))
        if course is None:
            raise SystemExit(f"Chưa có khóa '{args.course}'.")
        for model in ["fake"] if args.fake else args.models:
            print(f"\n== {model} ==")
            if args.fake:
                client: ChatClient = FakeClient(default=behavior.fake_reply)
            else:
                client = OllamaClient(model=model)
                warm_up(client, model)
            results[model] = evaluate(db, client, course, keys, args.repeat)
            report(model, results[model], args.compare_rules, args.repeat)

    args.out.mkdir(parents=True, exist_ok=True)
    path = args.out / f"behavior-{datetime.now():%Y%m%d-%H%M}.json"
    path.write_text(json.dumps(results, ensure_ascii=False, indent=2, default=str), "utf-8")
    print(f"\nBáo cáo chi tiết: {path}")


if __name__ == "__main__":
    main()
