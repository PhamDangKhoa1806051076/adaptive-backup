"""Tư vấn tài chính: học phí ước tính cho 2 phương án đăng ký kỳ tới và xét học bổng mẫu.

Hàm thuần nhận kết quả calc.summarize(): code tính mọi con số, cố vấn AI chỉ giải thích. Đơn giá,
số tín chỉ tối thiểu/tối đa và điều kiện học bổng lấy từ data/advising/finance.json (số MẪU).
"""

import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.modules.advising.rules import ADVISING_DIR, Curriculum

# Chương trình mẫu chỉ liệt kê một phần môn: phần tín chỉ còn thiếu để đủ tải ghi chung là dòng này
OTHER_LABEL = "Học phần khác theo kế hoạch đào tạo"


@dataclass(frozen=True)
class Scholarship:
    name: str
    min_term_gpa: float
    no_failed_in_term: bool
    min_term_credits: int


@dataclass(frozen=True)
class Finance:
    source: str
    currency: str
    price_per_credit: int
    retake_factor: float
    improve_factor: float
    min_credits: int
    max_credits: int
    scholarship: Scholarship
    payment_deadline: str


def parse_finance(raw: dict) -> Finance:
    s = raw["scholarship"]
    fin = Finance(
        source=raw.get("source", ""),
        currency=raw.get("currency", "đ"),
        price_per_credit=int(raw["price_per_credit"]),
        retake_factor=float(raw.get("retake_factor", 1.0)),
        improve_factor=float(raw.get("improve_factor", 1.0)),
        min_credits=int(raw["min_credits_per_term"]),
        max_credits=int(raw["max_credits_per_term"]),
        scholarship=Scholarship(
            name=s["name"],
            min_term_gpa=float(s["min_term_gpa"]),
            no_failed_in_term=bool(s.get("no_failed_in_term", True)),
            min_term_credits=int(s["min_term_credits"]),
        ),
        payment_deadline=raw.get("payment_deadline", ""),
    )
    if not 0 < fin.min_credits <= fin.max_credits:
        raise ValueError("min_credits_per_term phải dương và không lớn hơn max_credits_per_term")
    return fin


@lru_cache(maxsize=1)
def load_finance(path: Path = ADVISING_DIR / "finance.json") -> Finance:
    return parse_finance(json.loads(path.read_text(encoding="utf-8")))


def _plan(key: str, label: str, picks: list[dict], load: int, remaining: int, fin: Finance) -> dict:
    """Ghép danh sách môn, bù phần còn thiếu tới mức tải, tính học phí và số kỳ tới tốt nghiệp."""
    subjects = []
    for p in picks:
        factor = fin.retake_factor if p["retake"] else 1.0
        subjects.append(
            {
                "code": p["code"],
                "title": p["title"],
                "credits": p["credits"],
                "kind": "Học lại" if p["retake"] else "Môn mới",
                "fee": round(p["credits"] * fin.price_per_credit * factor),
            }
        )
    listed = sum(s["credits"] for s in subjects)
    target = min(load, remaining) if remaining else listed
    other = max(0, target - listed)
    credits = listed + other
    fee = sum(s["fee"] for s in subjects) + other * fin.price_per_credit
    return {
        "key": key,
        "label": label,
        "subjects": subjects,
        "other_credits": other,
        "other_label": OTHER_LABEL,
        "credits": credits,
        "fee": fee,
        "load_per_term": load,
        "remaining_after": max(0, remaining - credits),
        # Kỳ tới tính là 1 kỳ; các kỳ sau giữ mức tải này
        "terms_to_graduate": math.ceil(remaining / load) if remaining else 0,
    }


def plan_next_term(summary: dict, fin: Finance, curriculum: Curriculum) -> list[dict]:
    """Hai phương án kỳ tới: tiết kiệm (dừng ở số tín chỉ tối thiểu) và đủ tải (tới tối đa)."""
    remaining = summary["remaining_credits"]
    debts = [
        {"code": d["code"], "title": d["title"], "credits": d["credits"], "retake": True}
        for d in summary["debts"]
    ]
    nxt = [
        {"code": n["code"], "title": n["title"], "credits": n["credits"], "retake": False}
        for n in summary["next_subjects"]
    ]

    def required(code: str) -> bool:
        s = curriculum.subjects.get(code)
        return s.required if s else True

    # Tiết kiệm: môn nợ (đã xếp môn chặn nhiều trước), rồi môn bắt buộc mở khóa nhiều môn sau
    saving_pool = debts + sorted(
        (n for n in nxt if required(n["code"])),
        key=lambda n: (-len(curriculum.dependents(n["code"])), n["code"]),
    )
    saving, total = [], 0
    for p in saving_pool:
        if total >= fin.min_credits:
            break
        saving.append(p)
        total += p["credits"]

    full, total = [], 0
    for p in debts + nxt:
        if total + p["credits"] <= fin.max_credits:
            full.append(p)
            total += p["credits"]

    return [
        _plan("saving", "Tiết kiệm", saving, fin.min_credits, remaining, fin),
        _plan("full", "Đủ tải", full, fin.max_credits, remaining, fin),
    ]


def scholarship_check(summary: dict, fin: Finance) -> dict | None:
    """Xét điều kiện học bổng mẫu ở học kỳ gần nhất; None nếu chưa có điểm."""
    if not summary["terms"]:
        return None
    last = summary["terms"][-1]
    sch = fin.scholarship
    gpa = last["gpa"] or 0.0
    conditions = [
        {
            "label": f"Điểm trung bình học kỳ từ {sch.min_term_gpa:g}",
            "ok": gpa >= sch.min_term_gpa,
            "value": f"{gpa:.2f}",
        },
        {
            "label": f"Đăng ký từ {sch.min_term_credits} tín chỉ",
            "ok": last["credits"] >= sch.min_term_credits,
            "value": f"{last['credits']} tín chỉ",
        },
    ]
    if sch.no_failed_in_term:
        conditions.insert(
            1,
            {
                "label": "Không có môn điểm F trong học kỳ",
                "ok": last["failed_credits"] == 0,
                "value": f"{last['failed_credits']} tín chỉ F",
            },
        )
    return {
        "name": sch.name,
        "term": last["term"],
        "eligible": all(c["ok"] for c in conditions),
        "conditions": conditions,
    }


def finance_summary(summary: dict, fin: Finance, curriculum: Curriculum) -> dict:
    plans = plan_next_term(summary, fin, curriculum)
    return {
        "source": fin.source,
        "currency": fin.currency,
        "price_per_credit": fin.price_per_credit,
        "retake_factor": fin.retake_factor,
        "min_credits": fin.min_credits,
        "max_credits": fin.max_credits,
        "plans": plans,
        "fee_difference": plans[1]["fee"] - plans[0]["fee"],
        "scholarship": scholarship_check(summary, fin),
        "payment_deadline": fin.payment_deadline,
    }
