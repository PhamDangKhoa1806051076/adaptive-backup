"""Phần kiểm câu chữ và số liệu dùng chung cho các việc AI (hành vi, năng lực…)."""

import json
import re
from collections.abc import Iterable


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


def is_number(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


# Chỉ ngày tháng rõ ràng mới được bỏ qua; "62/75 câu" là số liệu, phải kiểm cả hai số
_DAY_MONTH = r"(?:0?[1-9]|[12]\d|3[01])/(?:0?[1-9]|1[0-2])"
DATE_RE = re.compile(
    rf"\d{{4}}-\d{{1,2}}-\d{{1,2}}|\b{_DAY_MONTH}/\d{{4}}\b"
    rf"|(?<!mỗi )\bngày\s+{_DAY_MONTH}\b(?!\s*/)",
    re.IGNORECASE,
)
NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)?")
PERCENT_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:%|phần trăm)", re.IGNORECASE)
FREE_NUMBERS = {0, 1, 2, 3, 4, 5}  # đếm nhỏ ("2 phiên ngắn") không cần đối chiếu
RATE_RE = re.compile(r"(_rate|_share)(_\w+)?$")


def is_rate(metric: str) -> bool:
    """Chỉ số dạng tỉ lệ 0–1 (được phép viết thành phần trăm); gồm cả week.<tỉ lệ>.prev / .now."""
    parts = metric.split(".")
    if len(parts) > 1 and parts[-1] in ("prev", "now"):
        parts.pop()
    return bool(RATE_RE.search(parts[-1]))


def _plain_text(text: str, names: Iterable[str]) -> str:
    for name in sorted(names, key=len, reverse=True):
        if name:
            text = re.sub(re.escape(name), " ", text, flags=re.IGNORECASE)
    return DATE_RE.sub(" ", text)


def numbers(text: str, names: Iterable[str] = (), allowed: set[float] | None = None) -> list[float]:
    """Các con số trong câu, bỏ ngày tháng và số nằm trong tên riêng ("Part 5").

    "2,3" vừa là số thập phân kiểu Việt vừa là danh sách ("độ khó 2,3"): có `allowed` mà 2,3 không
    có trong đó, còn 2 và 3 đều có, thì đọc là hai số.
    """
    out: list[float] = []
    for n in NUMBER_RE.findall(_plain_text(text, names)):
        value = float(n.replace(",", "."))
        if allowed is not None and "," in n and value not in allowed:
            parts = [float(x) for x in n.split(",")]
            if all(x in allowed for x in parts):
                out += parts
                continue
        out.append(value)
    return out


def percents(text: str, names: Iterable[str] = ()) -> list[float]:
    """Các con số viết dạng phần trăm trong câu."""
    return [float(n.replace(",", ".")) for n in PERCENT_RE.findall(_plain_text(text, names))]


def allowed_numbers(data: dict, free: Iterable[float] = FREE_NUMBERS) -> set[float]:
    """Các con số được phép viết: chỉ số dạng số trong hồ sơ (không quét chữ), kèm dạng làm tròn;
    tỉ lệ thì kèm dạng phần trăm và phần còn lại của nó."""
    allowed: set[float] = set(free)
    for metric, v in flatten(data).items():
        if not is_number(v):
            continue
        v = abs(v)
        allowed |= {v, round(v), round(v, 1)}
        if is_rate(metric) and 0 <= v <= 1:
            pct = v * 100
            allowed |= {round(pct), round(pct, 1), round(100 - pct), round(100 - pct, 1)}
    return allowed


EMOJI_RE = re.compile("[\U0001f000-\U0001faff☀-➿]")
LABEL_RE = re.compile(r"suggestion\s*:|gợi ý\s*:", re.IGNORECASE)
# Chỉ lời khuyên rõ ràng; giữ "nên" chỉ nguyên nhân ("vì trả lời vội nên sai nhiều")
ADVICE_RE = re.compile(r"\b(bạn|em) nên\b|^\s*nên\b|\bcần nên\b|\bhãy\b", re.IGNORECASE)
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
    """Bỏ từ bị lặp liền nhau ('vững vững'), trừ từ láy như 'dần dần' và số."""
    return REPEAT_RE.sub(
        lambda m: (
            m.group(0)
            if m.group(1).lower() in REDUPLICATIONS or m.group(1).isdigit()
            else m.group(1)
        ),
        text,
    )


def strip_advice(text: str, advice: re.Pattern = ADVICE_RE) -> str:
    """Bỏ các câu khuyên ('bạn nên', 'hãy'); nếu câu nào cũng là lời khuyên thì giữ nguyên."""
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

    Chuẩn hoá ngay trên `evidence`: AI hay ghi tỉ lệ dạng phần trăm (51 thay vì 0.51), và hay chép
    một chỉ số hai lần. Lặp thì chỉ giữ lần đầu, không bắt model nhỏ sửa lại cả bài vì lỗi này.
    """
    errors = []
    seen: set[str] = set()
    unique = []
    for ev in evidence:
        if ev.metric in seen:
            continue
        seen.add(ev.metric)
        unique.append(ev)
    evidence[:] = unique
    for ev in evidence:
        if ev.metric not in facts:
            errors.append(f"{where}: chỉ số '{ev.metric}' không có trong hồ sơ")
            continue
        actual = facts[ev.metric]
        if not is_number(actual):
            errors.append(f"{where}: '{ev.metric}' không phải chỉ số dạng số")
            continue
        as_percent = is_rate(ev.metric) and ev.value > 1 and abs(actual * 100 - ev.value) <= 1
        if as_percent or abs(actual - ev.value) <= 0.011:
            ev.value = actual
        else:
            errors.append(
                f"{where}: '{ev.metric}' trong hồ sơ là {actual}, không phải {ev.value:g}"
            )
    return errors
