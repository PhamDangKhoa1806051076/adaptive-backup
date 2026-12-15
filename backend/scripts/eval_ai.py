"""Chấm AI trên các học viên mẫu: giữ đúng vấn đề thật, bác đúng ca biên, đánh giá năng lực.

Chạy từ thư mục backend/, sau scripts.simulate_learners (thêm --edge để có ca biên), khi Ollama
đang chạy và backend đang TẮT (để luồng nền của backend không tranh việc):

    python -m scripts.eval_ai                                  # model đang dùng cho hành vi
    python -m scripts.eval_ai --task mastery                   # đánh giá năng lực + dự đoán
    python -m scripts.eval_ai --model gemma3:4b                # chấm model khác (mỗi lần một model)
    python -m scripts.eval_ai --host may_ban                   # chạy trên máy trong AI_HOSTS
    python -m scripts.eval_ai --compare-rules                  # so AI với chỉ dùng luật
    python -m scripts.eval_ai --repeat 3                       # đo độ ổn định khi chạy lặp
    python -m scripts.eval_ai --only doanmo bodo
    python -m scripts.eval_ai --fake                           # AI giả, chỉ để thử script

Mỗi lần chạy ghi ai_runs (trigger "eval") và kết quả như khi chạy thật, nên sau khi chấm có thể
đăng nhập tài khoản sim-* để xem. Báo cáo chi tiết (cả câu chữ AI viết) ghi vào --out.

Chuẩn chấm giống nhau cho mọi model và mọi máy: cùng bộ học viên mẫu, cùng seed (--seed, lần lặp
thứ k dùng seed + k), cùng các chỉ số và ngưỡng đạt (GATE). Mỗi lần chỉ chấm một model; các model
khác đang nằm trong bộ nhớ của máy đó được dỡ ra trước. Báo cáo ghi kèm model, máy, phiên bản prompt
và thông số chạy để so sánh kết quả giữa các máy. Không đạt ngưỡng thì thoát với mã 1.

Học viên mẫu do nhóm tự dựng và ngưỡng đã chỉnh theo chúng: điểm cao cho thấy AI làm đúng ý thiết
kế, chưa chứng minh đúng với người thật. Nên chấm thêm với --seed khác khi tạo học viên mẫu, và cần
bộ hồ sơ do người gán nhãn.
"""

import argparse
import json
import platform
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from statistics import mean
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal, engine
from app.models.ai import AiRun
from app.models.content import Course, Skill
from app.models.user import Enrollment, User
from app.modules.ai import behavior, mastery
from app.modules.ai.client import (
    AiError,
    ChatClient,
    FakeClient,
    OllamaClient,
    hosts,
    model_for,
    options,
)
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


GOOD_LEVELS = {"proficient", "mastered"}


def judge_mastery(key: str, run: AiRun | None, skill_order: list[str] | None = None) -> list[str]:
    """Những điểm sai ở task mastery; rỗng là đạt."""
    if run is None:
        return ["lần chạy bị xóa giữa chừng"]
    insufficient = bool((run.output or {}).get("insufficient_data"))
    if key == "moi" or insufficient:
        if key == "moi" and insufficient:
            return []
        return ["báo thiếu dữ liệu sai" if insufficient else "lẽ ra báo thiếu dữ liệu"]
    if run.status not in ("ok", "fixed"):
        return ["AI lỗi"]
    assess = run.input["assess"]
    skills = {s["skill"]: s for s in run.output["result"]["skills"] if s["skill"] in assess}
    if key == "vung":
        bad = [c for c, s in skills.items() if s["level"] not in GOOD_LEVELS]
        return [f"mức thấp ở {', '.join(bad)}"] if bad else []
    if key == "doanmo":
        return (
            []
            if any(s["main_error"] == "guessing" for s in skills.values())
            else ["không nhận ra đoán mò"]
        )
    if key == "saikhainiem":
        ordered = skill_order or list(assess)
        if len(ordered) < 3:
            return []
        third = skills.get(ordered[2], {})
        notes = []
        if (third.get("level"), third.get("main_error")) != ("attempted", "misconception"):
            notes.append(f"kỹ năng thứ ba: {third.get('level')}/{third.get('main_error')}")
        notes += [
            f"{c} chỉ {skills[c]['level']}"
            for c in ordered[:2]
            if c in skills and skills[c]["level"] not in GOOD_LEVELS
        ]
        return notes
    if key == "tienbo":
        raised = any(
            mastery.LEVELS.index(s["level"]) > mastery.LEVELS.index(assess[c]["reference_level"])
            for c, s in skills.items()
        )
        return [] if raised else ["không nâng mức kỹ năng nào dù tiến bộ"]
    return []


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


def summarize(task: str, run: AiRun | None) -> tuple[list[str], list[str], str | None, list]:
    """(kết luận chính, mục bác, câu tóm tắt, chi tiết) để in và ghi báo cáo."""
    result = ((run.output if run else None) or {}).get("result") or {}
    if task == "behavior":
        insights = result.get("insights", [])
        dismissed = [i["kind"] for i in result.get("dismissed_signals", [])]
        return [i["kind"] for i in insights], dismissed, result.get("summary"), insights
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
    return found, [], summary, skills


# Ngưỡng đạt cho đánh giá AI; model nào qua hết mới nên dùng
GATE = {
    "base_pass": 0.85,  # tỉ lệ đạt ở học viên mẫu cơ bản
    "edge_pass": 0.80,  # tỉ lệ đạt ở ca biên (phải bác đúng tín hiệu)
    "wrong_dismissals": 0,  # số lần bác mất vấn đề thật
    "failed": 0.05,  # tỉ lệ lần gọi vẫn sai sau khi cho sửa (tối đa)
    "stable": 0.80,  # tỉ lệ học viên mẫu cho cùng kết quả qua các lần lặp (khi --repeat > 1)
}


def evaluate(
    db: Session,
    client: ChatClient,
    course: Course,
    keys: list[str],
    repeat: int = 1,
    seed: int | None = None,
    task: str = "behavior",
) -> list[dict]:
    rows = []
    seed_before = settings.AI_SEED
    try:
        for key in keys:
            rows += _evaluate_one(db, client, course, key, repeat, seed, task)
    finally:
        settings.AI_SEED = seed_before
    return rows


def _check_fresh(db: Session, user: User, course: Course, key: str) -> None:
    """Học viên mẫu được dựng lùi từ ngày tạo; hồ sơ lại đọc theo cửa sổ 7/30 ngày tính đến hôm nay.
    Chấm vào ngày khác thì các cửa sổ trượt đi, luật và AI thấy dữ liệu khác hẳn (15/12: dữ liệu
    tạo ngày 13/12 làm 3 ca bị bắt nhầm học dồn). Nên dừng hẳn thay vì ra số sai."""
    persona = next(p for p in (*PERSONAS, *EDGE_PERSONAS) if p.key == key)
    enrolled = db.scalar(
        select(Enrollment.enrolled_at).where(
            Enrollment.user_id == user.id, Enrollment.course_id == course.id
        )
    )
    tz = ZoneInfo(settings.APP_TIMEZONE)
    made = enrolled.astimezone(tz).date() + timedelta(days=persona.days[0]) if enrolled else None
    if made != datetime.now(tz).date():
        hint = " --edge" if key in EDGE else ""
        raise SystemExit(
            f"Học viên mẫu '{key}' tạo ngày {made}, không phải hôm nay: chạy lại "
            f"python -m scripts.simulate_learners{hint} rồi chấm"
        )


def _evaluate_one(
    db: Session,
    client: ChatClient,
    course: Course,
    key: str,
    repeat: int,
    seed: int | None,
    task: str = "behavior",
) -> list[dict]:
    rows = []
    user = db.scalar(select(User).where(User.email == EMAIL.format(key=key)))
    if user is None:
        hint = " --edge" if key in EDGE else ""
        raise SystemExit(
            f"Chưa có học viên mẫu '{key}'. Chạy python -m scripts.simulate_learners{hint}"
        )
    _check_fresh(db, user, course, key)
    for turn in range(repeat):
        if seed is not None:
            settings.AI_SEED = seed + turn
        # Việc đang chờ của học viên mẫu trong khóa này nhường chỗ cho lần chấm
        db.execute(
            delete(AiRun).where(
                AiRun.user_id == user.id,
                AiRun.course_id == course.id,
                AiRun.task == task,
                AiRun.status.in_(("queued", "running")),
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
        run = execute(db, run, client=client)
        skill_order = (
            db.scalars(
                select(Skill.code).where(Skill.course_id == course.id).order_by(Skill.position)
            ).all()
            if task == "mastery"
            else None
        )
        notes = (
            judge_run(db, key, user, course, run)
            if task == "behavior"
            else judge_mastery(key, run, skill_order=skill_order)
        )
        rules = judge_rules(key, run) if task == "behavior" else None
        output = (run.output if run else None) or {}
        result = output.get("result") or {}
        found, dismissed, summary, details = summarize(task, run)
        adjusted = result.get("adjusted", [])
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
                "right_dismissals": (
                    len(set(dismissed) & EXPECTED[key].dismiss) if task == "behavior" else 0
                ),
                "wrong_dismissals": (
                    len(set(dismissed) & EXPECTED[key].keep) if task == "behavior" else 0
                ),
                "blocked": sum(len(e["errors"]) for e in (run.errors if run else None) or []),
                "tokens": output.get("tokens"),
                "truncated": output.get("truncated", 0),
                "context_warning": output.get("context_warning"),
                "summary": summary,
                "details": details,
                "adjusted": adjusted,
                "insights": result.get("insights", []) if task == "behavior" else [],
                "dismissed_signals": (
                    result.get("dismissed_signals", []) if task == "behavior" else []
                ),
                "errors": run.errors if run else None,
                "run_id": run.id if run else None,
            }
        )
        row = rows[-1]
        if task == "behavior":
            extra = f"bác: {', '.join(dismissed) or '-':<10} {row['note']}"
        else:
            code_note = f" (code chỉnh {len(adjusted)})" if adjusted else ""
            extra = f"{row['note']}{code_note}"
        print(
            f"{'ĐẠT ' if row['pass'] else 'SAI '} {key:<13} {row['status']:<7} "
            f"sửa {row['retries']} {row['seconds']:>6}s  {', '.join(found) or '-':<32} {extra}"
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
    if compare_rules and any(r.get("rules_pass") is not None for r in rows):
        print(f"   {'nhóm':<10} {'chỉ luật':>9} {'AI':>9}")
        for name, edge in (("cơ bản", False), ("ca biên", True)):
            group = [r for r in rows if r["edge"] == edge and r["called"]]
            if group:
                ai, rules = _score(group, "pass"), _score(group, "rules_pass")
                print(f"   {name:<10} {rules:>9} {ai:>9}")


def _ratio(rows: list[dict], field_name: str) -> float | None:
    judged = [r[field_name] for r in rows if r[field_name] is not None]
    return sum(judged) / len(judged) if judged else None


def gate(rows: list[dict], repeat: int) -> dict:
    """So kết quả với ngưỡng đạt GATE. Chỉ số không đo được (vd không có ca biên) thì bỏ qua."""
    called = [r for r in rows if r["called"]]
    seen: dict[str, set] = {}
    for r in rows:
        seen.setdefault(r["persona"], set()).add(
            (tuple(sorted(r["found"])), tuple(sorted(r["dismissed"])))
        )
    values = {
        "base_pass": _ratio([r for r in rows if not r["edge"]], "pass"),
        "edge_pass": _ratio([r for r in rows if r["edge"]], "pass"),
        "wrong_dismissals": sum(r["wrong_dismissals"] for r in rows),
        "failed": (
            sum(r["status"] != "ok" and r["status"] != "fixed" for r in called) / len(called)
            if called
            else None
        ),
        "stable": (
            sum(len(v) == 1 for v in seen.values()) / len(seen) if repeat > 1 and seen else None
        ),
    }
    checks = []
    for name, need in GATE.items():
        value = values[name]
        if value is None:
            continue
        at_most = name in ("wrong_dismissals", "failed")
        ok = value <= need if at_most else value >= need
        checks.append({"name": name, "value": value, "need": need, "at_most": at_most, "ok": ok})
    return {"passed": all(c["ok"] for c in checks), "checks": checks}


def print_gate(result: dict) -> None:
    def fmt(x: float) -> str:
        return f"{x:.0%}" if isinstance(x, float) else str(x)

    print(f"   NGƯỠNG ĐẠT: {'ĐẠT' if result['passed'] else 'CHƯA ĐẠT'}")
    for c in result["checks"]:
        sign = "<=" if c["at_most"] else ">="
        mark = "ok " if c["ok"] else "SAI"
        print(f"   [{mark}] {c['name']:<17} {fmt(c['value']):>5} (cần {sign} {fmt(c['need'])})")


def machine_info(url: str | None, model: str) -> dict:
    """Máy chạy model: phiên bản Ollama, phần model nằm trên card đồ họa, máy chạy script."""
    info: dict = {"host": url, "script_machine": platform.platform()}
    if not url:
        return info
    try:
        info["ollama"] = httpx.get(f"{url}/api/version", timeout=5).json().get("version")
        for m in httpx.get(f"{url}/api/ps", timeout=5).json().get("models", []):
            if m.get("name") == model or m.get("model") == model:
                info["gpu_ratio"] = round(m["size_vram"] / m["size"], 2) if m.get("size") else 0
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        pass
    return info


def unload_others(url: str, model: str) -> None:
    """Dỡ các model khác khỏi bộ nhớ máy `url`, để mỗi lần chấm chỉ có một model chạy."""
    try:
        loaded = httpx.get(f"{url}/api/ps", timeout=5).json().get("models", [])
        for m in loaded:
            if m.get("name") != model:
                httpx.post(
                    f"{url}/api/generate", json={"model": m["name"], "keep_alive": 0}, timeout=30
                )
                print(f"Đã dỡ {m['name']} khỏi bộ nhớ.")
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        pass  # không dỡ được thì vẫn chấm; Ollama tự xếp bộ nhớ


def warm_up(client: ChatClient, model: str) -> None:
    """Nạp model vào card trước để thời gian đo không tính lần nạp."""
    try:
        client.chat([{"role": "user", "content": "Trả lời {}"}], {"type": "object"})
    except AiError as e:
        raise SystemExit(f"{e}\nKiểm tra Ollama đang chạy và đã `ollama pull {model}`.") from e


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--task", choices=("behavior", "mastery"), default="behavior")
    parser.add_argument("--course", default="toeic")
    parser.add_argument("--model", help="model cần chấm (mặc định theo việc đang chọn)")
    parser.add_argument("--host", help="tên máy trong AI_HOSTS (mặc định: chọn như khi chạy thật)")
    parser.add_argument("--only", nargs="+", choices=list(EXPECTED), help="chỉ chấm các kiểu này")
    parser.add_argument("--edge", action="store_true", help="chấm cả ca biên")
    parser.add_argument("--compare-rules", action="store_true", help="so AI với chỉ dùng luật")
    parser.add_argument("--repeat", type=int, default=1, help="số lần chạy mỗi học viên mẫu")
    parser.add_argument("--seed", type=int, default=42, help="seed của model (lần lặp k: seed+k)")
    parser.add_argument("--fake", action="store_true", help="dùng AI giả (không cần Ollama)")
    parser.add_argument("--out", type=Path, default=Path("../data/ai_eval"))
    args = parser.parse_args()

    task_mod = behavior if args.task == "behavior" else mastery
    base = [p.key for p in PERSONAS]
    keys = args.only or (base + sorted(EDGE) if args.edge else base)
    model = "fake" if args.fake else (args.model or model_for(args.task))
    url = None
    if args.fake:
        client: ChatClient = FakeClient(default=task_mod.fake_reply)
    else:
        pool = hosts()
        if args.host and args.host not in pool.urls:
            raise SystemExit(f"Không có máy '{args.host}'. Các máy: {', '.join(pool.urls)}")
        try:
            url = pool.urls[args.host] if args.host else pool.pick(model)[0][1]
        except AiError as e:
            raise SystemExit(str(e)) from e
        client = OllamaClient(model=model, url=url)
    with worker_lock(engine) as lock, SessionLocal() as db:
        if lock is None:
            raise SystemExit("Backend đang giữ quyền chạy việc AI. Tắt backend rồi chấm lại.")
        course = db.scalar(select(Course).where(Course.code == args.course))
        if course is None:
            raise SystemExit(f"Chưa có khóa '{args.course}'.")
        print(f"\n== {args.task} · {model}{f' trên {url}' if url else ''} ==")
        if url:
            unload_others(url, model)
            warm_up(client, model)
        rows = evaluate(db, client, course, keys, args.repeat, seed=args.seed, task=args.task)
        report(model, rows, args.compare_rules, args.repeat)
        verdict = gate(rows, args.repeat)
        print_gate(verdict)

    result = {
        "task": args.task,
        "model": model,
        "prompt_version": task_mod.PROMPT_VERSION,
        "finished_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "machine": machine_info(url, model),
        "settings": {
            "options": options(seed=args.seed),
            "think": settings.AI_THINK,
            "max_fixes": settings.AI_MAX_FIXES,
            "repeat": args.repeat,
            "personas": keys,
        },
        "gate": verdict,
        "rows": rows,
    }
    args.out.mkdir(parents=True, exist_ok=True)
    name = model.replace(":", "_").replace("/", "_")
    path = args.out / f"{args.task}-{name}-{datetime.now():%Y%m%d-%H%M}.json"
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2, default=str), "utf-8")
    print(f"\nBáo cáo chi tiết: {path}")
    if not verdict["passed"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
