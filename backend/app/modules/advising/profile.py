"""Hồ sơ học vụ đưa cho cố vấn AI: chỉ những con số code đã tính, kèm vài phương án tính sẵn.

AI không tự tính GPA: các câu "học lại được 7 điểm thì GPA thành bao nhiêu", "muốn ra trường loại
Khá cần trung bình bao nhiêu" đã có đáp án trong hồ sơ để AI chỉ việc đọc và giải thích.
"""

from sqlalchemy.orm import Session

from app.models.user import User
from app.modules.advising import calc, service
from app.modules.advising import finance as finance_mod
from app.modules.advising.rules import load_curriculum, load_rules

MAX_DEBTS = 5
MAX_IMPROVE = 5
MAX_NEXT = 6
RETAKE_SCORES = (5.5, 7.0, 8.5)  # điểm C, B, A khi học lại
IMPROVE_SCORES = (7.0, 8.0, 8.5)  # điểm B, B+, A khi học cải thiện


def _fmt(x: float | None) -> str | None:
    return None if x is None else f"{x:.2f}"


def _money(x: int, currency: str) -> str:
    return f"{x:,}".replace(",", ".") + f" {currency}"


def finance_section(s: dict, cur) -> dict:
    """Mục "tài chính" của hồ sơ: số liệu học phí, 2 phương án kỳ tới, xét học bổng (đều MẪU)."""
    fin = finance_mod.load_finance()
    f = finance_mod.finance_summary(s, fin, cur)
    cy = f["currency"]
    plans = {}
    for p in f["plans"]:
        items = [
            f"{x['code']} {x['title']} ({x['credits']} tc, {x['kind'].lower()}, "
            f"{_money(x['fee'], cy)})"
            for x in p["subjects"]
        ]
        if p["other_credits"]:
            items.append(
                f"{p['other_label']} ({p['other_credits']} tc, "
                f"{_money(p['other_credits'] * fin.price_per_credit, cy)})"
            )
        plans[f"phương án {p['label']}"] = {
            "các môn": items,
            "tổng tín chỉ kỳ tới": p["credits"],
            "học phí ước tính kỳ tới": _money(p["fee"], cy),
            "tín chỉ còn lại sau kỳ tới": p["remaining_after"],
            "số học kỳ tới tốt nghiệp (tính cả kỳ tới, giữ mức tải này)": p["terms_to_graduate"],
        }
    out = {
        "nguồn số liệu": f["source"],
        "đơn giá một tín chỉ": _money(f["price_per_credit"], cy),
        "hệ số học phí học lại": f"{f['retake_factor']:g}",
        "số tín chỉ mỗi học kỳ chính": f"tối thiểu {f['min_credits']}, tối đa {f['max_credits']}",
        **plans,
        "chênh lệch học phí kỳ tới giữa 2 phương án": _money(f["fee_difference"], cy),
        "hạn đóng học phí": f["payment_deadline"],
    }
    sch = f["scholarship"]
    if sch:
        out[f"xét {sch['name']} theo học kỳ {sch['term']}"] = {
            "kết quả": "đạt" if sch["eligible"] else "chưa đạt",
            **{
                c["label"]: f"{'đạt' if c['ok'] else 'chưa đạt'} ({c['value']})"
                for c in sch["conditions"]
            },
        }
    return out


def advising_profile(db: Session, user: User) -> dict:
    rules, cur = load_rules(), load_curriculum()
    rows = service.rows_of(service.list_grades(db, user))
    s = calc.summarize(rows, rules, cur)
    if not rows:
        return {
            "bảng điểm": "chưa nhập",
            "chương trình": s["program"],
            "tổng tín chỉ chương trình": s["total_credits"],
            "ghi chú": "Sinh viên chưa nhập bảng điểm; hãy mời họ nhập ở mục Bảng điểm để được "
            "tư vấn theo số liệu riêng.",
        }
    title = {c: x.title for c, x in cur.subjects.items()}

    def name(code: str) -> str:
        return f"{code} {title.get(code, '')}".strip()

    debts = []
    for d in s["debts"][:MAX_DEBTS]:
        retake = {}
        for score in RETAKE_SCORES:
            sim = calc.simulate(rows, rules, cur, retakes=[(d["code"], score)])
            letter = rules.grade(score).letter
            retake[f"học lại đạt {score:g} ({letter})"] = (
                f"GPA tích lũy thành {_fmt(sim['gpa_after'])} "
                f"(xếp loại {rules.classify(sim['gpa_after'])})"
            )
        debts.append(
            {
                "môn": name(d["code"]),
                "tín chỉ": d["credits"],
                "điểm": d["score10"],
                "số lần đã học": d["attempts"],
                "bắt buộc": d["required"],
                "đang chặn các môn": [name(c) for c in d["blocks"]],
                "có khóa ôn trong hệ thống": bool(d["course"]),
                "nếu học lại": retake,
            }
        )
    improve = []
    for i in s["improvements"][:MAX_IMPROVE]:
        options = {}
        for score in IMPROVE_SCORES:
            if score <= i["score10"]:
                continue
            sim = calc.simulate(rows, rules, cur, retakes=[(i["code"], score)])
            letter = rules.grade(score).letter
            gain = sim["gpa_after"] - sim["gpa_before"]
            # Nhắc lại mã môn trong câu để model nhỏ không lấy số của môn bên cạnh
            options[f"cải thiện đạt {score:g} ({letter})"] = (
                f"{i['code']} đạt {score:g}: GPA tích lũy từ {_fmt(sim['gpa_before'])} "
                f"thành {_fmt(sim['gpa_after'])} "
                f"(tăng {_fmt(gain)}), xếp loại vẫn tính theo GPA tích lũy: "
                f"{rules.classify(sim['gpa_after'])}"
            )
        improve.append(
            {
                "môn": name(i["code"]),
                "tín chỉ": i["credits"],
                "điểm hiện tại": f"{i['score10']:g} ({i['letter']}, {i['point4']:g})",
                "nên đạt từ": f"{i['target_min10']:g} trở lên",
                "nếu chỉ cải thiện riêng môn này": options,
            }
        )
    targets = {}
    for label, low in reversed(rules.classification):
        if low < 2.0:
            continue
        t = calc.simulate(rows, rules, cur, target_gpa=low)["target"]
        if t["needed_avg4"] is None:
            msg = "đã học hết chương trình"
        elif not t["feasible"]:
            msg = f"không còn đạt được (tối đa {_fmt(t['best_possible'])})"
        else:
            msg = (
                f"cần trung bình {_fmt(t['needed_avg4'])} (thang 4) trên {t['remaining_credits']} "
                "tín chỉ còn lại"
            )
        # Nhắc lại tên loại trong câu để model nhỏ không đọc nhầm sang dòng kế bên
        targets[f"ra trường loại {label} (GPA ≥ {low:g})"] = f"loại {label}: {msg}"
    warn_label = {"warning": "ĐÃ CHẠM NGƯỠNG CẢNH BÁO", "near": "sát ngưỡng"}
    warnings = [
        f"{w['label']}: {w['value']:g} (ngưỡng {w['limit']:g}) – {warn_label[w['level']]}"
        for w in s["warnings"]
    ]
    return {
        "chương trình": s["program"],
        "quy chế áp dụng": s["rules_source"],
        "đang ở học kỳ": s["current_term"],
        "năm thứ": s["year"],
        "GPA tích lũy (thang 4)": _fmt(s["gpa"]),
        "xếp loại hiện tại": s["classification"],
        "tín chỉ đã tích lũy": s["earned_credits"],
        "tín chỉ đang nợ": s["debt_credits"],
        "tín chỉ còn lại để tốt nghiệp": s["remaining_credits"],
        "tổng tín chỉ chương trình": s["total_credits"],
        "GPA từng học kỳ": {f"HK{t['term']}": _fmt(t["gpa"]) for t in s["terms"]},
        "cảnh báo học tập": warnings or ["không có"],
        "môn đang nợ": debts or ["không nợ môn nào"],
        "gợi ý cải thiện điểm": improve or ["không có môn điểm thấp đáng cải thiện"],
        "mục tiêu tốt nghiệp": targets,
        "học lại so với ngưỡng giảm hạng Giỏi/Xuất sắc": (
            f"{s['honors']['retake_credits']} / {s['honors']['limit_credits']:g} tín chỉ"
            + (" (đã vượt)" if s["honors"]["over"] else "")
        ),
        "môn đăng ký được ngay": [name(n["code"]) for n in s["next_subjects"][:MAX_NEXT]],
        "tài chính": finance_section(s, cur),
    }
