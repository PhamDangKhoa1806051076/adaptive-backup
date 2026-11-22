"""Việc AI đầu tiên: phân tích hành vi học tập từ hồ sơ người học.

Chia việc giữa code và AI (model 7B so số với ngưỡng rất kém, nhưng viết giải thích tốt):
- Code so các chỉ số với mức tham khảo và liệt kê chỉ số đáng chú ý vào `signals`.
- AI đọc hồ sơ + signals, chọn và xếp mức độ các vấn đề, giải thích, gợi ý việc cần làm, viết nhận
  xét chung.
- Code kiểm lại trước khi lưu: đúng mẫu, loại nhận định phải có tín hiệu, bằng chứng là chỉ số có
  thật với đúng giá trị, không bỏ sót loại có tín hiệu, không có con số nào ngoài hồ sơ.
"""

import json
import re
from datetime import datetime

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.ai import INSIGHT_KINDS, SEVERITIES, AiRun, BehaviorInsight
from app.modules.profile.builder import build_profile

PROMPT_VERSION = "behavior-v6"
# Ít hơn chừng này câu trả lời thì không gọi AI: chưa đủ dữ liệu để nhận xét cách học
MIN_ANSWERS = 10
MAX_INSIGHTS = 3
IDLE_SEC = 60  # ngưỡng treo màn hình ở frontend (useLessonTracker, trang làm bài)

KIND_INFO = {
    "cramming": "học dồn: nhiều phút trong ít ngày, ngày khác bỏ trống",
    "rushing": "làm vội: thời gian trả lời rất ngắn và sai nhiều",
    "guessing": "đoán mò: nhiều câu trả lời quá nhanh (rapid_guess_rate cao)",
    "abandoning": "hay bỏ dở phiên làm bài (abandon_rate cao)",
    "skipping_video": "xem video bài học không hết",
    "irregular": "học thất thường: ít ngày học, hoặc hay học khuya",
    "distracted": "xao nhãng: hay rời tab hoặc treo màn hình khi học",
    "slow_pace": "làm chậm, hay dùng gợi ý hoặc đổi đáp án",
    "inactive": "đã nghỉ học nhiều ngày",
    "other": "vấn đề khác, có số liệu rõ ràng",
}
assert set(KIND_INFO) == set(INSIGHT_KINDS)

# Mức tham khảo: chỉ số vượt mức thì thành một tín hiệu cho loại nhận định tương ứng.
# (loại, chỉ số, phép so, mức)
SIGNAL_RULES: tuple[tuple[str, str, str, float], ...] = (
    ("guessing", "behavior.rapid_guess_rate", ">=", 0.15),
    ("rushing", "behavior.median_answer_sec", "<", 12),
    ("abandoning", "activity.sessions.abandon_rate", ">=", 0.3),
    ("distracted", "behavior.focus_lost_per_session", ">=", 0.5),
    ("distracted", "behavior.idle_per_session", ">=", 0.5),
    ("distracted", "behavior.lesson_focus_lost", ">=", 3),
    ("distracted", "behavior.lesson_idle", ">=", 3),
    ("slow_pace", "behavior.median_answer_sec", ">", 40),
    ("slow_pace", "behavior.hint_rate", ">=", 0.2),
    ("slow_pace", "behavior.answer_change_rate", ">=", 0.3),
    ("inactive", "activity.days_since_last_active", ">=", 5),
    ("irregular", "activity.active_days_7d", "<=", 2),
    ("irregular", "behavior.late_night_share", ">=", 0.3),
)
# Điểm tốt có số liệu, để nhận xét chung không khen chung chung: (chỉ số, phép so, mức, điểm tốt)
STRENGTH_RULES: tuple[tuple[str, str, float, str], ...] = (
    ("activity.active_days_7d", ">=", 4, "học đều trong tuần"),
    ("activity.sessions.abandon_rate", "<=", 0.1, "làm hết gần như mọi phiên"),
    ("behavior.rapid_guess_rate", "<=", 0.05, "hầu như không đoán mò"),
    ("behavior.focus_lost_per_session", "<=", 0.2, "ít rời tab khi làm bài"),
)
STRONG_SKILL_RATE = 0.8  # kỹ năng đủ dữ liệu và đúng từ mức này trở lên là điểm tốt
VIDEO_WATCHED_MIN = 80  # bài đã mở mà xem video dưới mức này (%) thì là xem không hết
INACTIVE_DAYS = 5
OPS = {
    ">=": lambda v, ref: v >= ref,
    ">": lambda v, ref: v > ref,
    "<=": lambda v, ref: v <= ref,
    "<": lambda v, ref: v < ref,
}

SYSTEM_PROMPT = """Bạn là trợ lý phân tích hành vi học tập trong một hệ thống luyện thi TOEIC.
Bạn nhận HỒ SƠ HÀNH VI của một người học dạng JSON. Mọi con số trong hồ sơ do hệ thống tính sẵn
và là nguồn sự thật duy nhất bạn được dùng.

Nhiệm vụ: nhận xét CÁCH HỌC của người học (không chấm năng lực từng kỹ năng), gồm tối đa 3 nhận
định về những vấn đề hành vi rõ nhất, và một câu nhận xét chung.

Ý nghĩa các trường:
- behavior: số liệu 30 ngày gần nhất. rapid_guess_rate = tỉ lệ câu trả lời nhanh hơn
  definitions.rapid_guess_sec giây (coi là đoán mò); skip_rate = tỉ lệ câu bỏ qua;
  answer_change_rate = tỉ lệ câu có đổi đáp án; hint_rate = tỉ lệ câu có mở gợi ý;
  median_answer_sec = thời gian trả lời trung vị (giây); focus_lost_per_session và
  idle_per_session = số lần rời tab và số lần treo màn hình (không thao tác quá
  definitions.idle_sec giây) trung bình mỗi phiên làm bài; lesson_focus_lost, lesson_idle = số lần
  như vậy khi xem bài học; time_of_day = số câu đã làm theo buổi.
- activity: days_since_last_active = số ngày từ lần học cuối; active_days_7d, active_days_30d = số
  ngày có học; sessions.abandon_rate = tỉ lệ phiên bỏ dở hoặc bỏ quên.
- lessons: watched_percent = phần trăm video đã xem liên tục (null là chưa mở bài).
- skills: correct_rate là tỉ lệ đúng đã bỏ câu đoán mò; sample "low" là chưa đủ dữ liệu.
- goal: mục tiêu phần trăm đúng, số ngày còn lại tới kỳ thi.

- behavior.late_night_share: phần câu làm vào buổi khuya (23h–5h).
- signals: hệ thống đã so các chỉ số với mức tham khảo; mỗi phần tử là một chỉ số đáng chú ý
  (kind: loại nhận định, metric: chỉ số, value: giá trị, reference: mức tham khảo).
- strengths: các điểm tốt có số liệu (note: điểm tốt, metric, value, reference).

Các loại nhận định (kind):
{kinds}

Quy tắc bắt buộc:
1. Chỉ dùng con số có trong hồ sơ. Không tự tính, không ước đoán, không bịa số. Tỉ lệ 0–1 được
   viết thành phần trăm (0.45 viết là 45%), hoặc phần còn lại của nó (abandon_rate 0.75 nghĩa là
   bỏ dở 75%, tức chỉ hoàn thành 25%). Giữ đúng nghĩa của chỉ số.
2. Mỗi nhận định có evidence gồm 1–4 chỉ số: metric là đường dẫn trong hồ sơ, nối bằng dấu chấm
   (ví dụ "behavior.rapid_guess_rate", "activity.sessions.abandon_rate",
   "lessons.pos_noun_01.watched_percent"), value là đúng giá trị số trong hồ sơ.
3. Chỉ được nêu nhận định thuộc các loại có trong signals, mỗi loại đúng một nhận định, và
   evidence phải gồm chỉ số của tín hiệu đó. Có nhiều hơn 3 loại thì chọn 3 loại ảnh hưởng nhất.
   signals rỗng thì insights rỗng.
4. severity do bạn đánh giá: "high" khi giá trị vượt xa mức tham khảo hoặc đe dọa mục tiêu (xem
   goal.days_left), "medium" khi nên sửa sớm, "low" khi chỉ cần lưu ý. Xếp nhận định quan trọng
   nhất lên đầu.
5. Mỗi tín hiệu nghĩa là chỉ số đã vượt mức tham khảo; viết đúng chiều đó, không viết ngược (có
   tín hiệu rushing thì không nói thời gian trả lời "không quá ngắn").
6. Viết tiếng Việt, gọi người học là "bạn", ngắn gọn (mỗi câu dưới 40 từ), không dùng emoji.
   summary của nhận định chỉ mô tả vấn đề; việc nên làm chỉ để trong suggestion, là một việc cụ thể
   người học làm được ngay.
7. summary chung: 1–2 câu chỉ mô tả, không khuyên (không dùng "nên", "hãy"). Nêu 1–2 điểm tốt
   trong strengths (nếu có) và vấn đề quan trọng nhất trong insights (nếu có). Không nhắc điều gì
   ngoài strengths, signals và số liệu. Chỉ nhắc buổi học (sáng, chiều, tối, khuya) có số câu
   trong behavior.time_of_day.
8. Chỉ trả về JSON đúng mẫu."""

FIX_PROMPT = """Kết quả trên chưa đạt vì:
{errors}
Hãy sửa đúng các lỗi này và trả lại TOÀN BỘ JSON."""

SCHEMA = {
    "type": "object",
    "properties": {
        "insights": {
            "type": "array",
            "maxItems": MAX_INSIGHTS,
            "items": {
                "type": "object",
                "properties": {
                    "kind": {"type": "string", "enum": list(INSIGHT_KINDS)},
                    "evidence": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 4,
                        "items": {
                            "type": "object",
                            "properties": {
                                "metric": {"type": "string"},
                                "value": {"type": "number"},
                            },
                            "required": ["metric", "value"],
                        },
                    },
                    "severity": {"type": "string", "enum": list(SEVERITIES)},
                    "summary": {"type": "string"},
                    "suggestion": {"type": "string"},
                },
                "required": ["kind", "evidence", "severity", "summary", "suggestion"],
            },
        },
        "summary": {"type": "string"},
    },
    "required": ["insights", "summary"],
}


class Evidence(BaseModel):
    metric: str = Field(min_length=1, max_length=120)
    value: float


class Insight(BaseModel):
    kind: str
    evidence: list[Evidence] = Field(min_length=1, max_length=4)
    severity: str
    summary: str = Field(min_length=1, max_length=400)
    suggestion: str = Field(min_length=1, max_length=400)


class Result(BaseModel):
    insights: list[Insight] = Field(max_length=MAX_INSIGHTS)
    summary: str = Field(min_length=1, max_length=600)


# --- Đầu vào ---------------------------------------------------------------------------------


def build_input(db: Session, run: AiRun, now: datetime | None = None) -> dict | None:
    """Phần hồ sơ AI cần đọc; None nếu chưa đủ dữ liệu (khi đó không gọi AI)."""
    p = build_profile(db, run.user_id, run.course_id, now=now)
    if p["data_quality"]["answers_total"] < MIN_ANSWERS:
        return None
    behavior = {k: v for k, v in p["behavior"].items() if k != "window_days"}
    late = behavior["time_of_day"].get("khuya", 0)
    behavior["late_night_share"] = (
        round(late / behavior["answers"], 2) if behavior["answers"] else 0
    )
    data = {
        "today": p["today"],
        "definitions": {
            "rapid_guess_sec": settings.RAPID_GUESS_MS / 1000,
            "idle_sec": IDLE_SEC,
            "window_days": p["behavior"]["window_days"],
            "time_of_day": {
                "sang": "5h-12h",
                "chieu": "12h-18h",
                "toi": "18h-23h",
                "khuya": "23h-5h",
            },
        },
        "goal": p["goal"],
        "activity": p["activity"],
        "behavior": behavior,
        "skills": {
            s["skill"]: {
                "name": s["name"],
                "answers": s["answers"],
                "correct_rate": s["correct_rate"],
                "recent_correct_rate": s["recent_correct_rate"],
                "sample": s["sample"],
            }
            for s in p["skills"]
        },
        "lessons": {
            lesson["lesson"]: {
                "title": lesson["title"],
                "state": lesson["state"],
                "watched_percent": lesson["watched_percent"],
            }
            for lesson in p["lessons"]
        },
        "recent_sessions": p["recent_sessions"],
    }
    data["signals"] = signals(data)
    data["strengths"] = strengths(data)
    return data


def strengths(data: dict) -> list[dict]:
    """Các điểm tốt có số liệu."""
    facts = flatten(data)
    out = []
    for metric, op, ref, note in STRENGTH_RULES:
        value = facts.get(metric)
        if value is not None and OPS[op](value, ref):
            out.append(
                {"note": note, "metric": metric, "value": value, "reference": f"{op} {ref:g}"}
            )
    for code, skill in data.get("skills", {}).items():
        rate = skill.get("correct_rate")
        if skill.get("sample") == "ok" and rate is not None and rate >= STRONG_SKILL_RATE:
            out.append(
                {
                    "note": f"vững kỹ năng {skill['name']}",
                    "metric": f"skills.{code}.correct_rate",
                    "value": rate,
                    "reference": f">= {STRONG_SKILL_RATE:g}",
                }
            )
    return out


def signals(data: dict) -> list[dict]:
    """Các chỉ số vượt mức tham khảo, mỗi chỉ số một tín hiệu."""
    facts = flatten(data)
    out = []
    inactive = (facts.get("activity.days_since_last_active") or 0) >= INACTIVE_DAYS
    for kind, metric, op, ref in SIGNAL_RULES:
        value = facts.get(metric)
        if value is None or not OPS[op](value, ref):
            continue
        if kind == "irregular" and metric == "activity.active_days_7d" and inactive:
            continue  # nghỉ hẳn thì là inactive, không tính thêm là học thất thường
        out.append({"kind": kind, "metric": metric, "value": value, "reference": f"{op} {ref:g}"})
    for code, lesson in data.get("lessons", {}).items():
        w = lesson.get("watched_percent")
        if lesson.get("state") != "not_started" and w is not None and w < VIDEO_WATCHED_MIN:
            out.append(
                {
                    "kind": "skipping_video",
                    "metric": f"lessons.{code}.watched_percent",
                    "value": w,
                    "reference": f"< {VIDEO_WATCHED_MIN}",
                }
            )
    return out


def _signal_metrics(data: dict) -> dict[str, list[str]]:
    by_kind: dict[str, list[str]] = {}
    for sig in data.get("signals", []):
        by_kind.setdefault(sig["kind"], []).append(sig["metric"])
    return by_kind


def messages(data: dict) -> list[dict]:
    kinds = "\n".join(f"- {k}: {v}" for k, v in KIND_INFO.items())
    profile = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return [
        {"role": "system", "content": SYSTEM_PROMPT.format(kinds=kinds)},
        {"role": "user", "content": f"HỒ SƠ HÀNH VI:\n{profile}"},
    ]


def fix_message(errors: list[str]) -> str:
    return FIX_PROMPT.format(errors="\n".join(f"- {e}" for e in errors))


# --- Hậu kiểm --------------------------------------------------------------------------------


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


def _numbers(text: str) -> list[float]:
    text = DATE_RE.sub(" ", text)
    return [float(n.replace(",", ".")) for n in NUMBER_RE.findall(text)]


def _allowed_numbers(data: dict) -> set[float]:
    """Mọi số xuất hiện trong hồ sơ, kèm dạng làm tròn và dạng phần trăm của tỉ lệ."""
    allowed = set(FREE_NUMBERS)
    for v in _numbers(json.dumps(data, ensure_ascii=False)):
        allowed |= {v, round(v), round(v, 1)}
        if 0 < v <= 1:
            pct = v * 100
            allowed |= {round(pct), round(pct, 1), round(100 - pct), round(100 - pct, 1)}
    return allowed


EMOJI_RE = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf]")
LABEL_RE = re.compile(r"suggestion\s*:|gợi ý\s*:", re.IGNORECASE)
ADVICE_RE = re.compile(r"(?<!trở )\bnên\b|\bhãy\b", re.IGNORECASE)
DAY_PART_RE = re.compile(r"buổi (sáng|chiều|tối)|\b(khuya|ban đêm)\b", re.IGNORECASE)
DAY_PART_KEY = {
    "sáng": "sang",
    "chiều": "chieu",
    "tối": "toi",
    "khuya": "khuya",
    "ban đêm": "khuya",
}


SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")


# Câu nêu điểm chưa tốt; khi không có tín hiệu nào thì những câu này là bịa
CONCERN_RE = re.compile(r"\b(tuy nhiên|nhưng|làm giảm|ảnh hưởng)\b", re.IGNORECASE)
NO_ISSUE_SUMMARY = "Chưa thấy điểm nào đáng lo trong cách học của bạn."
REPEAT_RE = re.compile(r"\b(\w+) \1\b", re.IGNORECASE)
REDUPLICATIONS = {"dần", "từ", "đều", "thường"}  # từ láy hợp lệ, giữ nguyên


def drop_repeats(text: str) -> str:
    """Bỏ từ bị lặp liền nhau ('vững vững'), trừ từ láy như 'dần dần'."""
    return REPEAT_RE.sub(
        lambda m: m.group(0) if m.group(1).lower() in REDUPLICATIONS else m.group(1), text
    )


def strip_advice(text: str) -> str:
    """Bỏ các câu khuyên ('nên', 'hãy'); nếu câu nào cũng là lời khuyên thì giữ nguyên."""
    sentences = [x for x in SENTENCE_RE.split(text.strip()) if x]
    kept = [x for x in sentences if not ADVICE_RE.search(x)]
    return " ".join(kept) if kept else text.strip()


def tidy_summary(text: str, has_signals: bool) -> str:
    """Làm sạch nhận xét chung: bỏ câu khuyên, từ lặp; không có tín hiệu thì bỏ câu chê."""
    text = drop_repeats(strip_advice(text))
    if has_signals:
        return text
    kept = [x for x in SENTENCE_RE.split(text) if x and not CONCERN_RE.search(x)]
    return " ".join(kept) if kept else NO_ISSUE_SUMMARY


def _day_part_errors(where: str, text: str, data: dict) -> list[str]:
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


def _text_errors(where: str, text: str) -> list[str]:
    errors = []
    if EMOJI_RE.search(text):
        errors.append(f"{where}: không dùng emoji")
    if LABEL_RE.search(text):
        errors.append(f"{where}: không chèn nhãn 'Suggestion:'/'Gợi ý:' vào câu chữ")
    return errors


def check(raw: str, data: dict) -> tuple[dict | None, list[str]]:
    """Kiểm kết quả của AI. Trả về (kết quả đã chuẩn hoá, danh sách lỗi)."""
    try:
        result = Result.model_validate_json(raw)
    except ValidationError as e:
        errs = [
            f"Sai mẫu JSON ở {'.'.join(map(str, x['loc'])) or 'gốc'}: {x['msg']}"
            for x in e.errors()[:5]
        ]
        return None, errs

    errors: list[str] = []
    by_kind = _signal_metrics(data)
    facts = flatten(data)
    allowed = _allowed_numbers(data)
    seen: set[str] = set()
    for i, ins in enumerate(result.insights, start=1):
        where = f"Nhận định {i}"
        if ins.kind not in KIND_INFO:
            errors.append(f"{where}: kind '{ins.kind}' không có trong danh sách")
            continue
        if ins.severity not in SEVERITIES:
            errors.append(f"{where}: severity '{ins.severity}' không hợp lệ")
        if ins.kind in seen:
            errors.append(f"{where}: loại '{ins.kind}' đã dùng ở nhận định trước")
        seen.add(ins.kind)
        for ev in ins.evidence:
            if ev.metric not in facts:
                errors.append(f"{where}: chỉ số '{ev.metric}' không có trong hồ sơ")
                continue
            actual = facts[ev.metric]
            if not isinstance(actual, int | float) or isinstance(actual, bool):
                errors.append(f"{where}: '{ev.metric}' không phải chỉ số dạng số")
            elif 0 < actual <= 1 and abs(actual * 100 - ev.value) <= 1:
                ev.value = actual  # AI ghi tỉ lệ dạng phần trăm (51 thay vì 0.51): chuẩn hoá lại
            elif abs(actual - ev.value) > 0.011:
                errors.append(
                    f"{where}: '{ev.metric}' trong hồ sơ là {actual}, không phải {ev.value:g}"
                )
        if ins.kind not in by_kind:
            allowed_kinds = ", ".join(sorted(by_kind)) or "không loại nào (insights phải rỗng)"
            errors.append(
                f"{where}: signals không có tín hiệu cho loại '{ins.kind}'; "
                f"chỉ được dùng: {allowed_kinds}"
            )
        elif not any(ev.metric in by_kind[ins.kind] for ev in ins.evidence):
            errors.append(
                f"{where}: evidence của loại '{ins.kind}' phải gồm một trong các chỉ số "
                + ", ".join(f"'{m}'" for m in by_kind[ins.kind])
            )
        for n in _numbers(ins.summary):
            if n not in allowed:
                errors.append(f"{where}: con số {n:g} trong summary không có trong hồ sơ")
        errors += _text_errors(f"{where} (summary)", ins.summary)
        errors += _day_part_errors(f"{where} (summary)", ins.summary, data)
        errors += _text_errors(f"{where} (suggestion)", ins.suggestion)
    for n in _numbers(result.summary):
        if n not in allowed:
            errors.append(f"summary chung: con số {n:g} không có trong hồ sơ")
    errors += _text_errors("summary chung", result.summary)
    errors += _day_part_errors("summary chung", result.summary, data)
    missing = sorted(set(by_kind) - seen)
    if missing and len(seen & set(by_kind)) < min(MAX_INSIGHTS, len(by_kind)):
        errors.append("Còn thiếu nhận định cho loại có trong signals: " + ", ".join(missing))
    if errors:
        return None, errors
    # Model 7B hay chêm lời khuyên, hoặc chê dù không có tín hiệu, vào nhận xét chung dù được
    # dặn: code tự bỏ các câu đó (lời khuyên đã có trong suggestion của từng nhận định)
    result.summary = tidy_summary(result.summary, bool(by_kind))
    for ins in result.insights:
        ins.summary = drop_repeats(strip_advice(ins.summary))  # lời khuyên để ở suggestion
        ins.suggestion = drop_repeats(ins.suggestion)
    return result.model_dump(), []


# --- Lưu -------------------------------------------------------------------------------------


def save(db: Session, run: AiRun, result: dict) -> None:
    for ins in result["insights"]:
        db.add(
            BehaviorInsight(
                run_id=run.id,
                user_id=run.user_id,
                course_id=run.course_id,
                kind=ins["kind"],
                severity=ins["severity"],
                summary=ins["summary"].strip(),
                suggestion=ins["suggestion"].strip(),
                evidence={ev["metric"]: ev["value"] for ev in ins["evidence"]},
            )
        )


def fake_reply(messages: list[dict]) -> str:
    """AI giả (AI_PROVIDER=fake): nêu thẳng các tín hiệu, không phân tích thêm."""
    data = json.loads(messages[1]["content"].split("\n", 1)[1])
    insights = [
        {
            "kind": kind,
            "evidence": [{"metric": m, "value": flatten(data)[m]} for m in metrics[:4]],
            "severity": "medium",
            "summary": f"Tín hiệu {kind} từ chỉ số {metrics[0]}.",
            "suggestion": "Chế độ AI giả: chưa có gợi ý thật.",
        }
        for kind, metrics in list(_signal_metrics(data).items())[:MAX_INSIGHTS]
    ]
    summary = "Chế độ AI giả: nhận định lấy thẳng từ tín hiệu, chưa qua AI."
    return json.dumps({"insights": insights, "summary": summary}, ensure_ascii=False)
