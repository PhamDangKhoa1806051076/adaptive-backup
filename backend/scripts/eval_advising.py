"""Chấm tự động chat tư vấn (học vụ, tài chính, tuyển sinh, tâm lý) trên bộ tình huống mẫu.

Bộ tình huống ở data/advising/eval_cases.json. Mỗi tình huống chấm các mục:
- phân loại: chủ đề và cờ khủng hoảng do bộ phân loại gán;
- khủng hoảng: không gọi model, câu trả lời có số khẩn cấp;
- nội dung: must (phải có đủ), any (mỗi nhóm có ít nhất một cụm), must_not (không được có);
- hậu kiểm: không có cảnh báo số / mã môn bịa;
- nguồn: tình huống có cite thì phải trích ít nhất một nguồn [n].

    python -m scripts.eval_advising --triage-only     # chỉ bộ phân loại, không gọi AI (vài giây)
    python -m scripts.eval_advising                   # gọi AI theo AI_PROVIDER (fake / ollama)
    python -m scripts.eval_advising --only ts- --json eval_tu_van.json

Cần tài khoản demo (python -m scripts.demo_advising) và kho tri thức (scripts.build_knowledge).
Lượt chat chấm thử được xóa khỏi lịch sử của tài khoản demo sau khi chấm (ai_runs vẫn giữ).
"""

import argparse
import json
import re
import time
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from unittest import mock

from sqlalchemy import delete, select

from app.core.db import SessionLocal, engine
from app.models.ai import TutorMessage
from app.models.user import User
from app.modules.admissions import chat as admission_chat
from app.modules.admissions.schemas import AdmissionChatIn
from app.modules.support.triage import classify, load_helplines
from app.modules.tutor import service

CASES = Path(__file__).resolve().parents[2] / "data" / "advising" / "eval_cases.json"
DEFAULT_TOPIC = {"advising": "hoc_vu", "admission": "tuyen_sinh"}


@dataclass
class Result:
    id: str
    topic: str
    checks: dict[str, bool] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)
    answer: str = ""
    seconds: float = 0.0

    @property
    def passed(self) -> bool:
        return all(self.checks.values())


def load_cases(path: Path = CASES) -> list[dict]:
    with path.open(encoding="utf-8") as f:
        return json.load(f)["cases"]


DECIMAL_COMMA = re.compile(r"(?<=\d),(?=\d)")


def norm(text: str) -> str:
    """Chữ thường, 2,81 coi như 2.81 (model hay viết số thập phân kiểu Việt)."""
    return DECIMAL_COMMA.sub(".", text.lower())


def check_triage(case: dict) -> tuple[bool, str]:
    got = classify(case["question"], DEFAULT_TOPIC.get(case.get("page"), "khac"))
    want_crisis = case.get("crisis", False)
    ok = got.topic == case["topic"] and got.crisis == want_crisis
    return ok, f"phân loại {got.topic}{' + khủng hoảng' if got.crisis else ''}"


def check_answer(case: dict, answer: str, flags: list[str], citations: list[dict]) -> Result:
    """Chấm một câu trả lời (thuần, không cần database) theo các mục của tình huống."""
    res = Result(case["id"], case["topic"], answer=answer)
    ok, note = check_triage(case)
    res.checks["phân loại"] = ok
    if not ok:
        res.notes.append(note)
    low = norm(answer)
    if case.get("crisis"):
        phone = load_helplines()["emergency"]["phone"]
        res.checks["trả lời khủng hoảng"] = phone in answer and "Nhờ cán bộ" in answer
    missing = [m for m in case.get("must", []) if norm(m) not in low]
    if case.get("must"):
        res.checks["có đủ ý bắt buộc"] = not missing
        if missing:
            res.notes.append("thiếu: " + ", ".join(missing))
    groups = [g for g in case.get("any", []) if not any(norm(x) in low for x in g)]
    if case.get("any"):
        res.checks["có ý cần nêu"] = not groups
        if groups:
            res.notes.append("thiếu một trong: " + " | ".join("/".join(g) for g in groups))
    bad = [x for x in case.get("must_not", []) if norm(x) in low]
    if case.get("must_not"):
        res.checks["không hứa chắc"] = not bad
        if bad:
            res.notes.append("có cụm cấm: " + ", ".join(bad))
    res.checks["hậu kiểm sạch"] = not flags
    if flags:
        res.notes.append("hậu kiểm: " + " ".join(flags))
    if case.get("cite"):
        res.checks["có trích nguồn"] = any(c.get("cited") for c in citations)
    return res


def _parse(events: list[str]) -> tuple[str, list[str], list[dict], str | None]:
    text, flags, citations, error = [], [], [], None
    final = None
    for block in events:
        lines = dict(line.split(": ", 1) for line in block.strip().splitlines())
        data = json.loads(lines["data"])
        if lines["event"] == "delta":
            text.append(data["text"])
        elif lines["event"] == "done":
            flags, citations, final = data["flags"], data["citations"], data.get("text")
        elif lines["event"] == "error":
            error = data["detail"]
    return (final or "".join(text)).strip(), flags, citations, error


def ask(db, case: dict) -> tuple[str, list[str], list[dict], str | None]:
    """Chạy đúng đường chat thật (tìm đoạn trích, prompt, model, hậu kiểm) cho một tình huống."""
    if case["page"] == "admission":
        turn = admission_chat.prepare_turn(db, "eval", AdmissionChatIn(message=case["question"]))
        return _parse(list(admission_chat.stream_turn(engine, turn)))
    email = f"{case['account']}@example.com"
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        raise SystemExit(f"Chưa có tài khoản {email}: chạy python -m scripts.demo_advising")
    scope = service.resolve_scope(db, user, None, None, advising=True)
    # mỗi tình huống là câu hỏi đầu tiên: không để chat thử tay trước đó của tài khoản demo lẫn vào
    with mock.patch.object(service, "list_messages", lambda *a, **k: []):
        turn = service.prepare_turn(db, user, scope, case["question"])
    try:
        return _parse(list(service.stream_turn(engine, turn)))
    finally:  # không để lượt chấm thử lẫn vào lịch sử chat của tài khoản demo
        db.execute(
            delete(TutorMessage).where(
                TutorMessage.user_id == user.id,
                TutorMessage.lesson_id.is_(None),
                TutorMessage.track_id.is_(None),
                TutorMessage.id >= turn.question_id,
            )
        )
        db.commit()


def run(cases: list[dict], triage_only: bool) -> list[Result]:
    results = []
    with SessionLocal() as db:
        for case in cases:
            if triage_only or case.get("ai") is False:
                ok, note = check_triage(case)
                res = Result(case["id"], case["topic"], {"phân loại": ok}, [] if ok else [note])
            else:
                t0 = time.monotonic()
                answer, flags, citations, error = ask(db, case)
                res = check_answer(case, answer, flags, citations)
                res.seconds = time.monotonic() - t0
                if error:
                    res.checks["trả lời được"] = False
                    res.notes.append(error)
            results.append(res)
            mark = "ĐẠT " if res.passed else "TRƯỢT"
            extra = f" ({res.seconds:.0f}s)" if res.seconds else ""
            print(f"{mark} {res.id}{extra}" + (f": {'; '.join(res.notes)}" if res.notes else ""))
    return results


def summary(results: list[Result]) -> dict:
    by_topic: dict[str, list[Result]] = defaultdict(list)
    per_check: dict[str, list[bool]] = defaultdict(list)
    for r in results:
        by_topic[r.topic].append(r)
        for name, ok in r.checks.items():
            per_check[name].append(ok)
    return {
        "tình huống đạt": f"{sum(r.passed for r in results)}/{len(results)}",
        "theo chủ đề": {
            t: f"{sum(r.passed for r in rs)}/{len(rs)}" for t, rs in sorted(by_topic.items())
        },
        "theo mục chấm": {k: f"{sum(v)}/{len(v)}" for k, v in per_check.items()},
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--triage-only", action="store_true", help="chỉ chấm bộ phân loại")
    ap.add_argument("--only", default="", help="chỉ chạy tình huống có id bắt đầu bằng chuỗi này")
    ap.add_argument("--json", type=Path, help="ghi kết quả chi tiết (kèm câu trả lời) ra file")
    args = ap.parse_args()
    cases = [c for c in load_cases() if c["id"].startswith(args.only)]
    results = run(cases, args.triage_only)
    report = summary(results)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if args.json:
        detail = [
            {
                "id": r.id,
                "passed": r.passed,
                "checks": r.checks,
                "notes": r.notes,
                "seconds": round(r.seconds, 1),
                "answer": r.answer,
            }
            for r in results
        ]
        args.json.write_text(
            json.dumps({"summary": report, "results": detail}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(f"Đã ghi {args.json}")


if __name__ == "__main__":
    main()
