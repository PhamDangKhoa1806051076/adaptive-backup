"""Bộ tính học vụ: GPA, nợ môn và môn bị chặn, gợi ý cải thiện, cảnh báo học tập, mô phỏng mục tiêu.

Hàm thuần (không đụng database) để test chắc chắn và để AI chỉ giải thích các con số code đã tính,
không tự tính. Mọi ngưỡng lấy từ Rules (data/advising/rules.json).
"""

import math
from dataclasses import dataclass

from app.modules.advising.rules import Curriculum, Rules


@dataclass(frozen=True)
class GradeRow:
    subject_code: str
    title: str
    credits: int
    term: int
    score10: float


def r2(x: float) -> float:
    return round(x + 1e-9, 2)


def final_attempts(rows: list[GradeRow], rules: Rules) -> dict[str, GradeRow]:
    """Lần học được tính vào GPA tích lũy của mỗi môn (điểm cao nhất hoặc lần sau cùng)."""
    out: dict[str, GradeRow] = {}
    for row in sorted(rows, key=lambda r: (r.term, r.score10)):
        cur = out.get(row.subject_code)
        if cur is None or rules.retake_policy == "latest" or row.score10 > cur.score10:
            out[row.subject_code] = row
    return out


def gpa_of(rows: list[GradeRow], rules: Rules) -> float | None:
    credits = sum(r.credits for r in rows)
    if not credits:
        return None
    return r2(sum(rules.grade(r.score10).point4 * r.credits for r in rows) / credits)


def year_of(term: int) -> int:
    return max(1, math.ceil(term / 2))


def summarize(rows: list[GradeRow], rules: Rules, curriculum: Curriculum) -> dict:
    """Toàn bộ số liệu cho trang Tư vấn và hồ sơ đưa cho cố vấn AI."""
    finals = final_attempts(rows, rules)
    final_list = list(finals.values())
    passed = {c: r for c, r in finals.items() if rules.passed(r.score10)}
    failed = {c: r for c, r in finals.items() if not rules.passed(r.score10)}
    current_term = max((r.term for r in rows), default=0)
    attempts: dict[str, int] = {}
    for r in rows:
        attempts[r.subject_code] = attempts.get(r.subject_code, 0) + 1

    cum_gpa = gpa_of(final_list, rules)
    graded_credits = sum(r.credits for r in final_list)
    earned = sum(r.credits for r in passed.values())
    debt = sum(r.credits for r in failed.values())

    terms = []
    for t in sorted({r.term for r in rows}):
        in_term = [r for r in rows if r.term == t]
        reg = sum(r.credits for r in in_term)
        fail = sum(r.credits for r in in_term if not rules.passed(r.score10))
        terms.append(
            {
                "term": t,
                "gpa": gpa_of(in_term, rules),
                "credits": reg,
                "failed_credits": fail,
                "failed_ratio": r2(fail / reg) if reg else 0.0,
            }
        )

    return {
        "program": curriculum.program,
        "rules_source": rules.source,
        "current_term": current_term,
        "year": year_of(current_term) if current_term else 0,
        "gpa": cum_gpa,
        "classification": rules.classify(cum_gpa) if cum_gpa is not None else None,
        "graded_credits": graded_credits,
        "earned_credits": earned,
        "debt_credits": debt,
        "total_credits": curriculum.total_credits,
        "remaining_credits": max(0, curriculum.total_credits - earned),
        "terms": terms,
        "debts": debts(failed, passed, attempts, curriculum),
        "improvements": improvements(passed, graded_credits, rules, curriculum),
        "warnings": warnings(terms, cum_gpa, debt, current_term, rules),
        "honors": honors_risk(rows, attempts, curriculum, rules),
        "next_subjects": next_subjects(passed, failed, curriculum),
    }


def debts(
    failed: dict[str, GradeRow],
    passed: dict[str, GradeRow],
    attempts: dict[str, int],
    curriculum: Curriculum,
) -> list[dict]:
    """Môn đang nợ, kèm các môn bị chặn (chưa đạt) vì môn này; môn chặn nhiều xếp trước."""
    out = []
    for code, row in failed.items():
        subj = curriculum.subjects.get(code)
        blocked = [c for c in curriculum.dependents(code) if c not in passed]
        direct = [c for c in blocked if code in curriculum.subjects[c].prerequisites]
        out.append(
            {
                "code": code,
                "title": subj.title if subj else row.title,
                "credits": row.credits,
                "score10": row.score10,
                "attempts": attempts.get(code, 1),
                "required": subj.required if subj else True,
                "blocks": blocked,
                "blocks_direct": direct,
                "course": subj.course if subj else None,
            }
        )
    out.sort(key=lambda d: (-len(d["blocks"]), not d["required"], -d["credits"], d["code"]))
    return out


def improvements(
    passed: dict[str, GradeRow], graded_credits: int, rules: Rules, curriculum: Curriculum
) -> list[dict]:
    """Môn đã đạt nhưng điểm thấp, xếp theo mức tăng GPA tích lũy nếu cải thiện lên mức mục tiêu."""
    target = rules.improve_target_point4
    out = []
    for code, row in passed.items():
        g = rules.grade(row.score10)
        if g.point4 >= rules.improve_below_point4 or not graded_credits:
            continue
        gain = row.credits * (target - g.point4) / graded_credits
        subj = curriculum.subjects.get(code)
        out.append(
            {
                "code": code,
                "title": subj.title if subj else row.title,
                "credits": row.credits,
                "score10": row.score10,
                "letter": g.letter,
                "point4": g.point4,
                "target_point4": target,
                "target_min10": rules.min10_for(target),
                "gpa_gain": r2(gain),
                "course": subj.course if subj else None,
            }
        )
    out.sort(key=lambda d: (-d["gpa_gain"], d["code"]))
    return out


def warnings(
    terms: list[dict], cum_gpa: float | None, debt: int, current_term: int, rules: Rules
) -> list[dict]:
    """Cảnh báo học tập cho học kỳ gần nhất: level 'warning' (đã chạm ngưỡng) hoặc 'near' (sát)."""
    if not terms:
        return []
    out: list[dict] = []
    last = terms[-1]

    def check(code: str, value: float | None, limit: float, label: str, below: bool = True):
        if value is None:
            return
        if (value < limit) if below else (value > limit):
            level = "warning"
        elif below and value < limit + rules.near_margin:
            level = "near"
        else:
            return
        out.append({"code": code, "level": level, "value": value, "limit": limit, "label": label})

    first = last["term"] == terms[0]["term"] and last["term"] == 1
    check(
        "term_gpa",
        last["gpa"],
        rules.term_gpa_first if first else rules.term_gpa,
        f"Điểm trung bình học kỳ {last['term']}",
    )
    by_year = rules.cumulative_gpa_by_year
    year = year_of(current_term)
    check(
        "cumulative_gpa",
        cum_gpa,
        by_year[min(year, len(by_year)) - 1],
        f"Điểm trung bình tích lũy (năm {year})",
    )
    check(
        "failed_ratio",
        last["failed_ratio"],
        rules.failed_ratio_in_term,
        f"Tỉ lệ tín chỉ không đạt học kỳ {last['term']}",
        below=False,
    )
    check("debt_credits", debt, rules.debt_credits, "Tổng tín chỉ nợ đọng", below=False)
    if (
        debt
        and not any(w["code"] == "debt_credits" for w in out)
        and debt > rules.debt_credits * 0.75
    ):
        out.append(
            {
                "code": "debt_credits",
                "level": "near",
                "value": debt,
                "limit": rules.debt_credits,
                "label": "Tổng tín chỉ nợ đọng",
            }
        )
    out.sort(key=lambda w: (w["level"] != "warning", w["code"]))
    return out


def honors_risk(
    rows: list[GradeRow], attempts: dict[str, int], curriculum: Curriculum, rules: Rules
) -> dict:
    """Khối lượng học lại so với ngưỡng giảm hạng tốt nghiệp Giỏi/Xuất sắc."""
    credit_of = {r.subject_code: r.credits for r in rows}
    retaken = sum(credit_of[c] * (n - 1) for c, n in attempts.items() if n > 1)
    limit = rules.honors_retake_ratio * curriculum.total_credits
    return {"retake_credits": retaken, "limit_credits": r2(limit), "over": retaken > limit}


def next_subjects(
    passed: dict[str, GradeRow], failed: dict[str, GradeRow], curriculum: Curriculum
) -> list[dict]:
    """Môn trong chương trình chưa học, đã đủ tiên quyết (đăng ký được ngay)."""
    out = []
    for s in sorted(curriculum.subjects.values(), key=lambda s: (s.semester, s.code)):
        if s.code in passed or s.code in failed:
            continue
        missing = [p for p in s.prerequisites if p not in passed]
        if not missing:
            out.append(
                {"code": s.code, "title": s.title, "credits": s.credits, "semester": s.semester}
            )
    return out


def simulate(
    rows: list[GradeRow],
    rules: Rules,
    curriculum: Curriculum,
    target_gpa: float | None = None,
    retakes: list[tuple[str, float]] | None = None,
) -> dict:
    """Thử: học lại / cải thiện vài môn với điểm dự kiến, và GPA mục tiêu lúc ra trường cần gì.

    Lúc ra trường mọi môn đều đạt, nên GPA cuối = (điểm các môn đã đạt + TB phần còn lại ×
    tín chỉ còn lại) / tổng tín chỉ chương trình.
    """
    next_term = max((r.term for r in rows), default=0) + 1
    by_code = {r.subject_code: r for r in rows}
    sim_rows = list(rows)
    applied = []
    for code, score in retakes or []:
        code = code.strip().upper()
        base = by_code.get(code)
        subj = curriculum.subjects.get(code)
        if base is None and subj is None:
            continue
        title = base.title if base else subj.title
        credits = base.credits if base else subj.credits
        sim_rows.append(GradeRow(code, title, credits, next_term, float(score)))
        applied.append({"code": code, "score10": float(score)})
    before = summarize(rows, rules, curriculum)
    after = summarize(sim_rows, rules, curriculum)
    out = {
        "applied": applied,
        "gpa_before": before["gpa"],
        "gpa_after": after["gpa"],
        "classification_after": after["classification"],
        "earned_after": after["earned_credits"],
        "target": None,
    }
    if target_gpa is not None:
        finals = final_attempts(sim_rows, rules)
        points = sum(
            rules.grade(r.score10).point4 * r.credits
            for r in finals.values()
            if rules.passed(r.score10)
        )
        earned = after["earned_credits"]
        total = max(curriculum.total_credits, earned)
        remaining = total - earned
        if remaining <= 0:
            final = r2(points / total) if total else 0.0
            out["target"] = {
                "target_gpa": target_gpa,
                "remaining_credits": 0,
                "needed_avg4": None,
                "feasible": final >= target_gpa,
                "best_possible": final,
            }
        else:
            needed = (target_gpa * total - points) / remaining
            best = (points + 4.0 * remaining) / total
            out["target"] = {
                "target_gpa": target_gpa,
                "remaining_credits": remaining,
                "needed_avg4": r2(max(needed, 0.0)),
                "needed_min10": rules.min10_for(needed) if 0 < needed <= 4 else None,
                "feasible": needed <= 4.0,
                "best_possible": r2(best),
            }
    return out
