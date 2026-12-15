"""Bộ tính tuyển sinh (hàm thuần): điểm xét tuyển, đối chiếu điểm chuẩn mẫu, gợi ý ngành.

Code tính mọi con số, chatbot tuyển sinh chỉ giải thích. Ngưỡng và mức ưu tiên lấy từ
data/admissions/rules.json.
"""

import math

from app.modules.admissions.data import METHOD_THPT, Catalog

DIM_LABELS = {
    "prog": "lập trình",
    "dsa": "tư duy giải thuật",
    "db_sql": "dữ liệu",
    "web": "giao diện web",
    "network": "mạng máy tính",
    "security": "bảo mật",
    "english": "tiếng Anh",
}
CHANCE_LABELS = {"high": "Khả năng cao", "consider": "Cân nhắc", "low": "Khả năng thấp"}
TREND_FLAT = 0.25  # điểm chuẩn đổi ít hơn mức này qua các năm thì coi là ổn định


def r2(x: float) -> float:
    return round(x + 1e-9, 2)


def priority_points(raw_total: float, area: str, group: str, cat: Catalog) -> float:
    """Điểm ưu tiên khu vực + đối tượng; tổng 3 môn từ ngưỡng (22,5) trở lên thì giảm dần:
    [(30 − tổng) / 7,5] × mức ưu tiên."""
    a = next((o for o in cat.areas if o.code == area), None)
    g = next((o for o in cat.groups if o.code == group), None)
    if a is None or g is None:
        raise ValueError("Khu vực hoặc đối tượng ưu tiên không hợp lệ")
    base = a.points + g.points
    if raw_total >= cat.taper_from:
        base = (cat.max_total - raw_total) / (cat.max_total - cat.taper_from) * base
    return r2(max(0.0, base))


def chance(diff: float, cat: Catalog) -> str:
    if diff >= cat.high_margin:
        return "high"
    if diff >= cat.low_margin:
        return "consider"
    return "low"


def trend(by_year: dict[int, float], years: tuple[int, ...]) -> dict:
    seq = [(y, by_year[y]) for y in years if y in by_year]
    change = r2(seq[-1][1] - seq[0][1]) if len(seq) > 1 else 0.0
    direction = "ổn định" if abs(change) < TREND_FLAT else ("tăng" if change > 0 else "giảm")
    return {
        "years": [y for y, _ in seq],
        "values": [v for _, v in seq],
        "change": change,
        "direction": direction,
    }


def check_scores(
    cat: Catalog, combo: str, scores: list[float], area: str = "KV3", group: str = ""
) -> dict:
    """Điểm xét tuyển (tổng 3 môn + ưu tiên) so với điểm chuẩn mẫu năm gần nhất (thi THPT) của
    từng ngành nhận tổ hợp này."""
    if combo not in cat.combos:
        raise ValueError(f"Tổ hợp {combo} không có trong danh sách")
    if len(scores) != 3 or any(not 0 <= s <= 10 for s in scores):
        raise ValueError("Cần đúng 3 điểm môn, mỗi điểm từ 0 đến 10")
    raw = r2(sum(scores))
    prio = priority_points(raw, area, group, cat)
    total = r2(min(cat.max_total, raw + prio))
    return {
        **compare_total(cat, combo, total),
        "scores": [r2(s) for s in scores],
        "raw_total": raw,
        "priority": prio,
    }


def compare_total(cat: Catalog, combo: str | None, total: float) -> dict:
    """So một điểm xét tuyển (đã gồm ưu tiên nếu có) với điểm chuẩn mẫu năm gần nhất.
    combo=None (câu hỏi chỉ nêu tổng điểm): so với mọi ngành."""
    if combo is not None and combo not in cat.combos:
        raise ValueError(f"Tổ hợp {combo} không có trong danh sách")
    if not 0 <= total <= cat.max_total:
        raise ValueError(f"Điểm xét tuyển phải từ 0 đến {cat.max_total:g}")
    total = r2(total)
    year = cat.years[-1]
    rows, other = [], []
    for p in cat.programs:
        by_year = p.cutoffs[METHOD_THPT]
        if combo is not None and combo not in p.combos:
            other.append({"code": p.code, "title": p.title, "combos": list(p.combos)})
            continue
        cutoff = by_year[year]
        diff = r2(total - cutoff)
        key = chance(diff, cat)
        rows.append(
            {
                "code": p.code,
                "title": p.title,
                "cutoff": cutoff,
                "diff": diff,
                "chance": key,
                "chance_label": CHANCE_LABELS[key],
                "trend": trend(by_year, cat.years),
            }
        )
    rows.sort(key=lambda r: (-r["diff"], r["code"]))
    return {
        "combo": combo,
        "subjects": list(cat.combos[combo]) if combo else [],
        "scores": None,
        "raw_total": total,
        "priority": 0.0,
        "total": total,
        "year": year,
        "method": cat.methods[METHOD_THPT]["label"],
        "programs": rows,
        "not_accepting": other,
    }


def cosine(a: tuple[float, ...] | list[float], b: tuple[float, ...] | list[float]) -> float:
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(x * x for x in b))
    if not na or not nb:
        return 0.0
    return sum(x * y for x, y in zip(a, b, strict=True)) / (na * nb)


def interest_match(cat: Catalog, answers: list[int]) -> list[dict]:
    """Xếp ngành theo độ gần (cosine) giữa câu trả lời 0–5 và vector 7 chiều của ngành."""
    if len(answers) != len(cat.dimensions) or any(not 0 <= a <= 5 for a in answers):
        raise ValueError(f"Cần {len(cat.dimensions)} câu trả lời, mỗi câu từ 0 đến 5")
    out = []
    for p in cat.programs:
        reasons = [
            DIM_LABELS.get(d, d)
            for d, a, v in zip(cat.dimensions, answers, p.vector, strict=True)
            if a >= 4 and v >= 4
        ]
        out.append(
            {
                "code": p.code,
                "track": p.track,
                "title": p.title,
                "match": round(cosine(answers, p.vector) * 100),
                "reasons": reasons,
            }
        )
    out.sort(key=lambda r: (-r["match"], r["code"]))
    return out
