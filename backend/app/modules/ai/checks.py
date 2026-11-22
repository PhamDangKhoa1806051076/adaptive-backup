"""Phần kiểm câu chữ và số liệu dùng chung cho các việc AI (hành vi, năng lực…)."""

import json
import re


def flatten(data, prefix: str = "") -> dict[str, object]:
    """{"a": {"b": 1}, "c": [2]} -> {"a.b": 1, "c.0": 2}"""
    out: dict[str, object] = {}
    if isinstance(data, dict):
        for k, v in data.items():
            out.update(flatten(v, f"{prefix}{k}."))
    elif isinstance(data, list):
        for i, v in enumerate(data):
            out.update(flatten(v, f"{prefix}{i}."))
    else:
        out[prefix[:-1]] = data
    return out


DATE_RE = re.compile(r"\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}(?:/\d{2,4})?")
NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)?")
FREE_NUMBERS = {0, 1, 2, 3, 4, 5}  # đếm nhỏ ("2 phiên ngắn", "Part 5") không cần đối chiếu


def numbers(text: str) -> list[float]:
    text = DATE_RE.sub(" ", text)
    return [float(n.replace(",", ".")) for n in NUMBER_RE.findall(text)]


def allowed_numbers(data: dict) -> set[float]:
    """Mọi số xuất hiện trong hồ sơ, kèm dạng làm tròn và dạng phần trăm của tỉ lệ."""
    allowed = set(FREE_NUMBERS)
    for v in numbers(json.dumps(data, ensure_ascii=False)):
        allowed |= {v, round(v), round(v, 1)}
        if 0 < v <= 1:
            pct = v * 100
            allowed |= {round(pct), round(pct, 1), round(100 - pct), round(100 - pct, 1)}
    return allowed


EMOJI_RE = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf]")
LABEL_RE = re.compile(r"suggestion\s*:|gợi ý\s*:", re.IGNORECASE)
ADVICE_RE = re.compile(r"(?<!trở )\bnên\b|\bhãy\b", re.IGNORECASE)
# Chỉ lời khuyên rõ ràng; giữ "nên" chỉ nguyên nhân ("gần đây đúng 100% nên được xếp Khá")
STRICT_ADVICE_RE = re.compile(r"\b(bạn|em) (nên|cần)\b|^\s*nên\b|\bhãy\b", re.IGNORECASE)
DAY_PART_RE = re.compile(r"buổi (sáng|chiều|tối)|\b(khuya|ban đêm)\b", re.IGNORECASE)
DAY_PART_KEY = {
    "sáng": "sang",
    "chiều": "chieu",
    "tối": "toi",
    "khuya": "khuya",
    "ban đêm": "khuya",
}


SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")


REPEAT_RE = re.compile(r"\b(\w+) \1\b", re.IGNORECASE)
REDUPLICATIONS = {"dần", "từ", "đều", "thường"}  # từ láy hợp lệ, giữ nguyên


def drop_repeats(text: str) -> str:
    """Bỏ từ bị lặp liền nhau ('vững vững'), trừ từ láy như 'dần dần'."""
    return REPEAT_RE.sub(
        lambda m: m.group(0) if m.group(1).lower() in REDUPLICATIONS else m.group(1), text
    )


def strip_advice(text: str, advice: re.Pattern = ADVICE_RE) -> str:
    """Bỏ các câu khuyên ('nên', 'hãy'); nếu câu nào cũng là lời khuyên thì giữ nguyên."""
    sentences = [x for x in SENTENCE_RE.split(text.strip()) if x]
    kept = [x for x in sentences if not advice.search(x)]
    return " ".join(kept) if kept else text.strip()


def day_part_errors(where: str, text: str, data: dict) -> list[str]:
    """Buổi học được nhắc tới phải có câu trả lời trong behavior.time_of_day."""
    counts = data.get("behavior", {}).get("time_of_day", {})
    errors = []
    for m in DAY_PART_RE.finditer(text):
        word = (m.group(1) or m.group(2)).lower()
        if not counts.get(DAY_PART_KEY[word]):
            errors.append(
                f"{where}: hồ sơ không có câu nào làm vào buổi {word} "
                f"(behavior.time_of_day = {json.dumps(counts, ensure_ascii=False)})"
            )
    return errors


def text_errors(where: str, text: str) -> list[str]:
    errors = []
    if EMOJI_RE.search(text):
        errors.append(f"{where}: không dùng emoji")
    if LABEL_RE.search(text):
        errors.append(f"{where}: không chèn nhãn 'Suggestion:'/'Gợi ý:' vào câu chữ")
    return errors


def evidence_errors(where: str, evidence: list, facts: dict[str, object]) -> list[str]:
    """Bằng chứng phải là chỉ số dạng số có trong hồ sơ, đúng giá trị.

    AI hay ghi tỉ lệ dạng phần trăm (51 thay vì 0.51): chuẩn hoá lại ngay trên `evidence`.
    """
    errors = []
    for ev in evidence:
        if ev.metric not in facts:
            errors.append(f"{where}: chỉ số '{ev.metric}' không có trong hồ sơ")
            continue
        actual = facts[ev.metric]
        if not isinstance(actual, int | float) or isinstance(actual, bool):
            errors.append(f"{where}: '{ev.metric}' không phải chỉ số dạng số")
        elif 0 < actual <= 1 and abs(actual * 100 - ev.value) <= 1:
            ev.value = actual
        elif abs(actual - ev.value) > 0.011:
            errors.append(
                f"{where}: '{ev.metric}' trong hồ sơ là {actual}, không phải {ev.value:g}"
            )
    return errors
