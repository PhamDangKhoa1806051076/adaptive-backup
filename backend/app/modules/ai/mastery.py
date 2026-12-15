"""Việc AI thứ hai (task "mastery"): đánh giá năng lực từng kỹ năng, dự đoán phiên tới.

Chia việc giữa code và AI, giống phân tích hành vi:
- Code tính mức tham khảo của từng kỹ năng từ tỉ lệ đúng (đã bỏ câu đoán mò), các mức AI được chọn
  (lệch 1 mức khi xu hướng gần đây khác hẳn), các kiểu lỗi có dấu hiệu trong số liệu, độ tin cậy
  theo số câu đã làm, và khoảng dự đoán tham khảo theo thống kê.
- AI chọn mức, kiểu lỗi, thu hẹp hoặc dịch khoảng dự đoán, và giải thích bằng số liệu.
- Code kiểm lại trước khi lưu. Kỹ năng làm quá ít câu thì code tự ghi "chưa đủ dữ liệu".
- Khoảng tham khảo được lưu cùng kết quả, để sau này so AI với công thức thuần.
"""

import json
import math
import re
from datetime import UTC, datetime
from statistics import median

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import Attempt, PracticeSession
from app.models.ai import MAIN_ERRORS, AiRun, ScorePrediction, SkillAssessment
from app.models.content import Course, Skill
from app.modules.ai.checks import (
    SENTENCE_RE,
    STRICT_ADVICE_RE,
    allowed_numbers,
    drop_repeats,
    flatten,
    is_number,
    numbers,
    strip_advice,
    text_errors,
)
from app.modules.ai.client import model_for
from app.modules.ai.predictions import PREDICTED_MODES
from app.modules.content.course_config import parse_course_config
from app.modules.profile.builder import MIN_SAMPLE, build_profile
from app.modules.profile.fingerprint import data_fingerprint

PROMPT_VERSION = "mastery-v7"

# Mức năng lực theo thứ tự (not_started do code ghi cho kỹ năng chưa làm câu nào)
LEVELS = ("attempted", "familiar", "proficient", "mastered")
LEVEL_INFO = {
    "attempted": "mới làm: đúng dưới 50%",
    "familiar": "làm quen: đúng 50% đến dưới 70%",
    "proficient": "khá: đúng 70% đến dưới 85%",
    "mastered": "thành thạo: đúng từ 85% và đã làm ít nhất 10 câu",
}
LEVEL_FLOORS = (("mastered", 0.85), ("proficient", 0.7), ("familiar", 0.5), ("attempted", 0.0))
MASTERED_MIN_ANSWERS = 10
TREND_GAP = 0.15  # tỉ lệ đúng gần đây lệch chừng này so với tỉ lệ chung thì cho lệch 1 mức
RECENT_MIN = 5
# So xu hướng khi phần trước cửa sổ gần đây cũng có ít nhất RECENT_MIN câu: với 9 câu, 5 câu gần
# nhất là quá nửa lịch sử, lệch 1–2 câu sai đã vượt TREND_GAP mà chưa nói lên điều gì.
TREND_MIN_ANSWERS = 2 * RECENT_MIN

ERROR_INFO = {
    "misconception": "hiểu sai khái niệm: câu sai lặp lại, lần nào cũng chọn cùng một đáp án sai",
    "careless": "bất cẩn: nắm bài (đúng từ 70%) nhưng vẫn sai nhiều câu dễ (độ khó 1)",
    "guessing": "đoán mò: nhiều câu trả lời quá nhanh, bị loại khỏi tỉ lệ đúng",
    "none": "không có kiểu lỗi nổi bật",
}
assert set(ERROR_INFO) == set(MAIN_ERRORS)
GUESS_MIN = 3  # số câu đoán mò tối thiểu
GUESS_SHARE = 0.15  # và phần câu đoán mò trên tổng số câu của kỹ năng
MISCONCEPTION_MIN_QUESTIONS = 2
MISCONCEPTION_SHARE = 0.7
CARELESS_RATE = 0.7  # bất cẩn: đúng nhiều
CARELESS_MIN = 2  # mà vẫn sai ít nhất 2 câu dễ, và sai câu dễ không ít hơn sai chung

DEFAULT_SESSION_SIZE = 5
PREDICTION_STEP = 5  # khoảng tham khảo làm tròn ra bội của 5

SYSTEM_PROMPT = """Bạn là trợ lý đánh giá năng lực, đang hỗ trợ người học <<SUBJECT>>.
Bạn nhận HỒ SƠ NĂNG LỰC của một người học dạng JSON. Mọi con số trong hồ sơ do hệ thống tính sẵn
và là nguồn sự thật duy nhất bạn được dùng.

Nhiệm vụ:
1. Với MỖI kỹ năng trong "assess" (đúng một mục cho mỗi kỹ năng): "skill" ghi đúng MÃ kỹ năng là
   khóa trong assess (ví dụ mã kỹ năng có sẵn), chọn level trong allowed_levels, chọn main_error
   trong allowed_errors, viết reason 1-2 câu giải thích vì sao chọn level đó, kèm evidence.
2. Dự đoán phần trăm câu đúng của phiên luyện tập kế tiếp: chọn khoảng low-high (số nguyên)
   nằm trong prediction.reference_low đến prediction.reference_high, với high - low không nhỏ hơn
   prediction.min_width, viết reason 1-2 câu.

Ý nghĩa các trường:
- skills.<mã>: answers = số câu đã làm (đã bỏ câu đoán mò); correct_rate = tỉ lệ đúng;
  recent_correct_rate = tỉ lệ đúng của recent_answers câu gần nhất; by_difficulty = số câu và số
  câu đúng theo độ khó 1-3; rapid_guesses_excluded = số câu đoán mò đã loại; repeated_wrong =
  số câu sai từ 2 lần trở lên (questions) và số câu trong đó lần nào cũng chọn cùng một đáp án sai
  (same_choice); frequent_wrong_choices = đáp án sai hay chọn kèm lý do sai (why_wrong).
- assess.<mã>: reference_level = mức hệ thống tính từ correct_rate; allowed_levels, allowed_errors
  = các lựa chọn được phép; notes = vì sao có thêm lựa chọn.
- prediction: base_rate = tỉ lệ đúng hệ thống ước tính cho phiên tới; session_size = số câu một
  phiên; reference_low, reference_high = khoảng tham khảo (phần trăm).

Các mức (level):
<<LEVELS>>

Các kiểu lỗi (main_error):
<<ERRORS>>

Quy tắc bắt buộc:
1. Chỉ dùng con số có trong hồ sơ, không tự tính. Tỉ lệ 0-1 viết thành phần trăm (0.84 viết 84%).
2. reason của kỹ năng chỉ giải thích level bằng tỉ lệ đúng và tỉ lệ đúng gần đây. Chọn level khác
   reference_level thì nêu lý do có trong notes. KHÔNG nói về kiểu lỗi trong reason: hệ thống tự
   viết câu về lỗi theo main_error bạn chọn.
3. main_error: chọn kiểu lỗi khác "none" chỉ khi nó có trong allowed_errors và số liệu cho thấy rõ.
   allowed_levels có mức cao hơn reference_level vì tỉ lệ đúng gần đây cao hơn hẳn thì chọn mức
   cao hơn đó: người học đang tiến bộ, giữ mức cũ là đánh giá thấp họ.
4. evidence gồm 1-3 chỉ số của chính kỹ năng đó, metric là một trong: skills.<mã>.correct_rate,
   skills.<mã>.recent_correct_rate, skills.<mã>.answers, skills.<mã>.rapid_guesses_excluded,
   skills.<mã>.repeated_wrong.questions; value là đúng giá trị số trong hồ sơ.
5. Khoảng dự đoán được thu hẹp hoặc dịch về một phía so với khoảng tham khảo khi có lý do: kỹ
   năng yếu, hay đoán mò, hoặc tiến bộ gần đây. reason của dự đoán nêu tỉ lệ đúng chung, tỉ lệ
   đúng các phiên gần đây và lý do đó; không nhắc "khoảng tham khảo".
6. Câu chữ trong reason viết tiếng Việt cho người học đọc: gọi người học là "bạn", gọi kỹ năng bằng
   name, gọi mức bằng tên tiếng Việt (Mới làm, Làm quen, Khá, Thành thạo), không chép tên trường
   (correct_rate, base_rate…) vào reason. Mỗi câu dưới 35 từ, không emoji, không khuyên.
7. Chỉ trả về JSON đúng mẫu."""

FIX_PROMPT = """Kết quả trên chưa đạt vì:
{errors}
Hãy sửa đúng các lỗi này và trả lại TOÀN BỘ JSON, mỗi kỹ năng đúng một mục (sửa mục cũ, không
thêm mục mới)."""

SCHEMA = {
    "type": "object",
    "properties": {
        "skills": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "skill": {"type": "string"},
                    "level": {"type": "string", "enum": list(LEVELS)},
                    "main_error": {"type": "string", "enum": list(MAIN_ERRORS)},
                    "reason": {"type": "string", "maxLength": 400},
                    "evidence": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 3,
                        "items": {
                            "type": "object",
                            "properties": {
                                "metric": {"type": "string"},
                                "value": {"type": "number"},
                            },
                            "required": ["metric", "value"],
                        },
                    },
                },
                "required": ["skill", "level", "main_error", "reason", "evidence"],
            },
        },
        "prediction": {
            "type": "object",
            "properties": {
                "low": {"type": "integer"},
                "high": {"type": "integer"},
                "reason": {"type": "string", "maxLength": 400},
            },
            "required": ["low", "high", "reason"],
        },
    },
    "required": ["skills", "prediction"],
}


def schema(data: dict) -> dict:
    """Khuôn đầu ra: ép mã kỹ năng phải là một khóa trong assess."""
    codes = list(data["assess"])
    skills_schema = SCHEMA["properties"]["skills"]
    skill_item = skills_schema["items"]
    # Ép sẵn khoảng dự đoán vào khuôn để model không phải sửa lại vì lệch khoảng tham khảo
    pred = data["prediction"]
    lo, hi, width = pred["reference_low"], pred["reference_high"], pred["min_width"]
    pred_schema = SCHEMA["properties"]["prediction"]
    return {
        **SCHEMA,
        "properties": {
            **SCHEMA["properties"],
            "prediction": {
                **pred_schema,
                "properties": {
                    **pred_schema["properties"],
                    "low": {"type": "integer", "minimum": lo, "maximum": max(lo, hi - width)},
                    "high": {"type": "integer", "minimum": min(hi, lo + width), "maximum": hi},
                },
            },
            "skills": {
                **skills_schema,
                "minItems": len(codes),
                "maxItems": len(codes),
                "items": {
                    **skill_item,
                    "properties": {
                        **skill_item["properties"],
                        "skill": {"type": "string", "enum": codes or ["none"]},
                    },
                },
            },
        },
    }


class Evidence(BaseModel):
    metric: str = Field(min_length=1, max_length=120)
    value: float


class SkillResult(BaseModel):
    skill: str
    level: str
    main_error: str
    reason: str = Field(min_length=1, max_length=400)
    evidence: list[Evidence] = Field(min_length=1, max_length=3)


class Prediction(BaseModel):
    low: int
    high: int
    reason: str = Field(min_length=1, max_length=400)


class Result(BaseModel):
    skills: list[SkillResult]
    prediction: Prediction


# --- Đầu vào ---------------------------------------------------------------------------------


def reference_level(rate: float, answers: int) -> str:
    for level, floor in LEVEL_FLOORS:
        if rate >= floor:
            if level == "mastered" and answers < MASTERED_MIN_ANSWERS:
                return "proficient"
            return level
    return "attempted"


def confidence(answers: int) -> str:
    return "high" if answers >= 20 else "medium" if answers >= 10 else "low"


def assess_skill(s: dict) -> dict:
    """Mức tham khảo, các lựa chọn được phép và độ tin cậy của một kỹ năng đủ dữ liệu."""
    rate, answers = s["correct_rate"], s["answers"]
    ref = reference_level(rate, answers)
    i = LEVELS.index(ref)
    allowed, notes = [ref], []
    if ref == "proficient" and rate >= dict(LEVEL_FLOORS)["mastered"] - 1e-9:
        # Tránh model bịa lý do ("hệ thống không có mức Thành thạo") khi đúng gần hết mà ít câu
        notes.append(
            f"{s['name']}: tỉ lệ đúng đủ mức 'mastered' nhưng mới {answers} câu, "
            f"cần ít nhất {MASTERED_MIN_ANSWERS} câu: giữ 'proficient' (chỉ riêng kỹ năng này)"
        )
    recent = s["recent_correct_rate"]
    improving = False
    if recent is not None and s["recent_answers"] >= RECENT_MIN and answers >= TREND_MIN_ANSWERS:
        improving = recent - rate >= TREND_GAP - 1e-9
        if improving and i + 1 < len(LEVELS):
            up = LEVELS[i + 1]
            if up != "mastered" or answers >= MASTERED_MIN_ANSWERS:
                allowed.append(up)
                # Chỉ ghi "được nâng" thì model 4B vẫn giữ mức cũ: nói thẳng mức nên chọn
                notes.append(
                    "tỉ lệ đúng gần đây cao hơn hẳn tỉ lệ chung: đang tiến bộ, "
                    f"nên chọn level '{up}'"
                )
        if rate - recent >= TREND_GAP - 1e-9 and i > 0:
            allowed.append(LEVELS[i - 1])
            notes.append("tỉ lệ đúng gần đây thấp hơn hẳn tỉ lệ chung: được hạ 1 mức")

    errors = ["none"]
    rapid = s["rapid_guesses_excluded"]
    if rapid >= GUESS_MIN and rapid / (answers + rapid) >= GUESS_SHARE - 1e-9:
        errors.append("guessing")
        notes.append(f"{rapid} câu trả lời quá nhanh đã bị loại: có dấu hiệu đoán mò")
    rw = s["repeated_wrong"]
    if (
        rw["questions"] >= MISCONCEPTION_MIN_QUESTIONS
        and rw["same_choice"] / rw["questions"] >= MISCONCEPTION_SHARE - 1e-9
    ):
        errors.append("misconception")
        notes.append("câu sai lặp lại đều chọn cùng một đáp án sai: có dấu hiệu hiểu sai khái niệm")
    easy = s["by_difficulty"].get("1", {"answers": 0, "correct": 0})
    easy_wrong = easy["answers"] - easy["correct"]
    # Đang tiến bộ rõ thì câu dễ sai là từ lúc mới học, không phải bất cẩn. Gắn cả hai ghi chú
    # ("nên nâng mức" và "có thể bất cẩn") làm model nhỏ chọn giữ nguyên mức.
    if (
        not improving
        and rate >= CARELESS_RATE - 1e-9
        and easy_wrong >= CARELESS_MIN
        and easy_wrong / easy["answers"] >= 1 - rate - 1e-9
    ):
        errors.append("careless")
        notes.append("đúng nhiều nhưng sai câu dễ không ít hơn câu khó: có thể do bất cẩn")
    return {
        "name": s["name"],
        "reference_level": ref,
        "allowed_levels": allowed,
        "allowed_errors": errors,
        "confidence": confidence(answers),
        "notes": notes,
    }


def fixed_assessment(s: dict) -> dict:
    """Kỹ năng chưa đủ dữ liệu: code tự ghi, không qua AI."""
    n = s["answers"]
    return {
        "skill": s["skill"],
        "level": "attempted" if n else "not_started",
        "confidence": "insufficient_data",
        "main_error": "none",
        "reason": f"Mới làm {n} câu, chưa đủ để đánh giá." if n else "Chưa làm câu nào.",
        "evidence": {f"skills.{s['skill']}.answers": n},
    }


def mastery_fingerprint(
    db: Session, user_id: int, course_id: int, now: datetime | None = None
) -> str:
    """Không đổi nghĩa là đánh giá lại cũng đọc đúng dữ liệu cũ."""
    model = "fake" if settings.AI_PROVIDER == "fake" else model_for("mastery")
    return data_fingerprint(db, user_id, course_id, now, PROMPT_VERSION, model)


def has_enough_data(db: Session, user_id: int, course_id: int, now: datetime | None = None) -> bool:
    """Ít nhất một kỹ năng đủ MIN_SAMPLE câu hợp lệ (không tính đoán mò)."""
    now = now or datetime.now(UTC)
    return (
        db.scalar(
            select(Attempt.skill_id)
            .join(PracticeSession, PracticeSession.id == Attempt.session_id)
            .where(
                Attempt.user_id == user_id,
                PracticeSession.course_id == course_id,
                Attempt.is_rapid_guess.is_(False),
                Attempt.answered_at <= now,
            )
            .group_by(Attempt.skill_id)
            .having(func.count(Attempt.id) >= MIN_SAMPLE)
            .limit(1)
        )
        is not None
    )


def reference_prediction(p: dict) -> dict:
    """Khoảng % đúng tham khảo của phiên tới: tỉ lệ đúng ước tính ± 1 độ lệch chuẩn."""
    rated = [s for s in p["skills"] if s["answers"]]
    total = sum(s["answers"] for s in rated)
    overall = sum(s["correct_rate"] * s["answers"] for s in rated) / total if total else 0.0
    practice_sessions = [
        s for s in p["recent_sessions"] if s.get("mode", "practice") in PREDICTED_MODES
    ]
    done = [s for s in practice_sessions if s["end"] == "submitted" and s["total"]]
    base = overall
    recent = None
    if len(done) >= 2:
        recent = sum(s["correct"] for s in done) / sum(s["total"] for s in done)
        base = (overall + recent) / 2
    sizes = [s["total"] for s in practice_sessions if s["total"]]
    n = round(median(sizes)) if sizes else DEFAULT_SESSION_SIZE
    sd = math.sqrt(base * (1 - base) / n)
    min_width = math.ceil(100 / n)
    low = max(0, math.floor((base - sd) * 100 / PREDICTION_STEP) * PREDICTION_STEP)
    high = min(100, math.ceil((base + sd) * 100 / PREDICTION_STEP) * PREDICTION_STEP)
    while high - low < min_width:
        low, high = max(0, low - PREDICTION_STEP), min(100, high + PREDICTION_STEP)
    return {
        "overall_rate": round(overall, 2),
        "recent_sessions_rate": round(recent, 2) if recent is not None else None,
        "base_rate": round(base, 2),
        "session_size": n,
        "reference_low": low,
        "reference_high": high,
        "min_width": min_width,
    }


def build_input(db: Session, run: AiRun, now: datetime | None = None) -> dict | None:
    """Phần hồ sơ AI cần đọc; None nếu chưa kỹ năng nào đủ dữ liệu (khi đó không gọi AI)."""
    fingerprint = mastery_fingerprint(db, run.user_id, run.course_id, now)
    p = build_profile(db, run.user_id, run.course_id, now=now)
    ready = [s for s in p["skills"] if s["sample"] == "ok"]
    if not ready:
        return None
    course = db.get(Course, run.course_id)
    config = parse_course_config(course.config).ai
    keep = (
        "name",
        "answers",
        "correct_rate",
        "recent_answers",
        "recent_correct_rate",
        "by_difficulty",
        "median_answer_sec",
        "rapid_guesses_excluded",
        "skipped",
        "repeated_wrong",
        "frequent_wrong_choices",
        "days_since_practice",
    )
    return {
        "_fingerprint": fingerprint,
        "today": p["today"],
        "course": {"code": course.code, "subject": config.subject or course.title},
        "goal": p["goal"],
        "behavior": {
            k: p["behavior"][k]
            for k in ("rapid_guess_rate", "median_answer_sec", "answer_change_rate", "hint_rate")
        },
        "skills": {s["skill"]: {k: s[k] for k in keep} for s in ready},
        "assess": {s["skill"]: assess_skill(s) for s in ready},
        "not_enough_data": [fixed_assessment(s) for s in p["skills"] if s["sample"] != "ok"],
        "recent_sessions": [
            {k: s[k] for k in ("date", "end", "total", "answered", "correct")}
            for s in p["recent_sessions"]
        ],
        "prediction": reference_prediction(p),
    }


def messages(data: dict) -> list[dict]:
    levels = "\n".join(f"- {k}: {v}" for k, v in LEVEL_INFO.items())
    errors = "\n".join(f"- {k}: {v}" for k, v in ERROR_INFO.items())
    subject = (data.get("course") or {}).get("subject") or "khóa học này"
    system = (
        SYSTEM_PROMPT.replace("<<SUBJECT>>", subject)
        .replace("<<LEVELS>>", levels)
        .replace("<<ERRORS>>", errors)
    )
    # Kỹ năng chưa đủ dữ liệu do code ghi, không đưa cho AI để khỏi rối
    shown = {k: v for k, v in data.items() if not k.startswith("_") and k != "not_enough_data"}
    profile = json.dumps(shown, ensure_ascii=False, separators=(",", ":"))
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": f"HỒ SƠ NĂNG LỰC:\n{profile}"},
    ]


def fix_message(errors: list[str]) -> str:
    return FIX_PROMPT.format(errors="\n".join(f"- {e}" for e in errors))


# --- Hậu kiểm --------------------------------------------------------------------------------

LEVEL_LABEL = {
    "not_started": "Chưa học",
    "attempted": "Mới làm",
    "familiar": "Làm quen",
    "proficient": "Khá",
    "mastered": "Thành thạo",
}
ERROR_LABEL = {"misconception": "hiểu sai khái niệm", "careless": "bất cẩn", "guessing": "đoán mò"}
# Model 7B hay chép nguyên tên trường vào câu chữ: code đổi sang cách gọi tiếng Việt
FIELD_WORDS = (
    {
        "recent_correct_rate": "tỉ lệ đúng gần đây",
        "recent_sessions_rate": "tỉ lệ đúng các phiên gần đây",
        "correct_rate": "tỉ lệ đúng",
        "overall_rate": "tỉ lệ đúng chung",
        "base_rate": "tỉ lệ đúng ước tính",
        "session_size": "số câu mỗi phiên",
        "recent_answers": "số câu gần đây",
        "rapid_guesses_excluded": "số câu trả lời quá nhanh",
        "repeated_wrong": "số câu sai lặp lại",
        "same_choice": "số câu chọn cùng đáp án sai",
        "frequent_wrong_choices": "đáp án sai hay chọn",
        "median_answer_sec": "thời gian trả lời",
        "days_since_practice": "số ngày chưa luyện",
        "by_difficulty": "kết quả theo độ khó",
        "reference_level": "mức tham khảo",
        "allowed_levels": "các mức",
        "main_error": "kiểu lỗi",
    }
    | LEVEL_LABEL
    | ERROR_LABEL
)
QUOTE = "['\"“”‘’]?"
# "tỉ lệ đúng gần đây 80% gần đây" (đổi từ "recent_correct_rate 80% gần đây") -> bỏ đuôi lặp
TAIL_REPEAT_RE = re.compile(r"(gần đây|ước tính|chung) (\d+(?:[.,]\d+)?%?) \1\b")
IDENT_RE = re.compile(r"\b[a-z]+(?:_[a-z]+)+\b", re.IGNORECASE)
EVIDENCE_TALK_RE = re.compile(r"\bevidence\b", re.IGNORECASE)
# Câu nói về kiểu lỗi. Lý do của kỹ năng: bỏ hết, code tự viết câu về lỗi theo main_error.
# Lý do của dự đoán: chỉ giữ câu nói về kiểu lỗi có kỹ năng mang lỗi đó.
ERROR_WORDS = {
    "guessing": r"(?<!dự )đoán|quá nhanh|guessing",
    "misconception": r"hiểu sai|hiểu lầm|nhầm lẫn|sai lặp|lặp lại|sai liên tục|cùng một đáp án"
    r"|misconception",
    "careless": r"bất cẩn|cẩu thả|careless",
}


def error_talk(keep: set[str] = frozenset()) -> re.Pattern:
    words = [w for e, w in ERROR_WORDS.items() if e not in keep]
    if not (keep - {"none"}):
        words.append(r"\blỗi\b")
    return re.compile("|".join(words), re.IGNORECASE) if words else re.compile(r"(?!)")


# Ngưỡng có trong quy tắc, AI được nhắc tới
RULE_NUMBERS = {50, 70, 85, MASTERED_MIN_ANSWERS, round(TREND_GAP * 100), 100}


def plain_words(text: str, names: dict[str, str]) -> str:
    """Đổi tên trường, tên mức, mã kỹ năng sang tiếng Việt; bỏ câu kiểu 'Evidence: …'."""
    text = " ".join(x for x in SENTENCE_RE.split(text.strip()) if not EVIDENCE_TALK_RE.search(x))
    words = FIELD_WORDS | names
    keys = "|".join(re.escape(k) for k in sorted(words, key=len, reverse=True))
    pattern = re.compile(
        rf"{QUOTE}\b(?:skills\.\w+\.|prediction\.|assess\.\w+\.)?({keys})\b{QUOTE}",
        re.IGNORECASE,
    )

    def sub(m: re.Match) -> str:
        word = words[next(k for k in words if k.lower() == m.group(1).lower())]
        before = text[: m.start()].rstrip()
        return word[:1].upper() + word[1:] if not before or before[-1] in ".!?" else word

    return TAIL_REPEAT_RE.sub(r"\1 \2", pattern.sub(sub, text))


def drop_sentences(text: str, pattern: re.Pattern) -> str:
    return " ".join(x for x in SENTENCE_RE.split(text.strip()) if x and not pattern.search(x))


def pct(rate: float) -> int:
    return round(rate * 100)


def rate_sentence(s: dict) -> str:
    text = f"Bạn đúng {pct(s['correct_rate'])}% trong {s['answers']} câu"
    if s["recent_correct_rate"] is not None:
        text += f", {s['recent_answers']} câu gần đây đúng {pct(s['recent_correct_rate'])}%"
    return text + "."


def error_sentence(error: str, s: dict) -> str:
    """Câu về kiểu lỗi do code viết, theo đúng số liệu."""
    if error == "guessing":
        n = s["rapid_guesses_excluded"]
        return f"Có {n} câu trả lời quá nhanh nên không được tính vào tỉ lệ đúng."
    if error == "misconception":
        q, same = s["repeated_wrong"]["questions"], s["repeated_wrong"]["same_choice"]
        if q == same:
            return f"Có {q} câu sai lặp lại, lần nào cũng chọn cùng một đáp án sai."
        return f"Có {q} câu sai lặp lại, {same} câu trong đó lần nào cũng chọn cùng một đáp án sai."
    if error == "careless":
        easy = s["by_difficulty"]["1"]
        wrong = easy["answers"] - easy["correct"]
        return f"Vẫn sai {wrong}/{easy['answers']} câu dễ dù tỉ lệ đúng khá cao."
    return ""


def clean_evidence(code: str, evidence: list, facts: dict) -> dict[str, float]:
    """Giữ chỉ số dạng số có thật (lấy giá trị thật trong hồ sơ); thiếu thì code tự thêm."""
    kept: dict[str, float] = {}
    for ev in evidence:
        v = facts.get(ev.metric)
        if ev.metric.startswith(f"skills.{code}.") and is_number(v):
            kept[ev.metric] = v
    if not kept:
        metric = f"skills.{code}.correct_rate"
        kept[metric] = facts[metric]
    return dict(list(kept.items())[:3])


def _key(text: str) -> str:
    return re.split(r"[:(]", text)[0].strip().lower()


def skill_code(value: str, names: dict[str, str]) -> str:
    """Model 7B hay ghi tên kỹ năng ("Trạng từ", "Danh từ (pos_noun)") thay vì mã: đổi về mã."""
    value = value.strip()
    if value in names:
        return value
    inside = [code for code in names if re.search(rf"\b{re.escape(code)}\b", value)]
    if len(inside) == 1:
        return inside[0]
    same = [code for code, name in names.items() if _key(name) == _key(value)]
    return same[0] if len(same) == 1 else value


def check(raw: str, data: dict) -> tuple[dict | None, list[str]]:
    """Kiểm kết quả của AI. Trả về (kết quả đã chuẩn hoá kèm phần code tự ghi, danh sách lỗi).

    Lỗi về lựa chọn (mức, khoảng dự đoán, số bịa) thì trả lại cho AI sửa. Lỗi câu chữ thì code tự
    làm sạch: đổi tên trường sang tiếng Việt, bỏ câu khuyên, bỏ câu nói về lỗi rồi tự viết câu về
    lỗi theo main_error. main_error không có dấu hiệu thì về "none". Mọi chỗ code tự chỉnh ghi vào
    "adjusted" để báo cáo.
    """
    try:
        result = Result.model_validate_json(raw)
    except ValidationError as e:
        errs = [
            f"Sai mẫu JSON ở {'.'.join(map(str, x['loc'])) or 'gốc'}: {x['msg']}"
            for x in e.errors()[:5]
        ]
        return None, errs

    errors: list[str] = []
    adjusted: list[str] = []
    assess = data["assess"]
    facts = flatten(data)
    pred = data["prediction"]
    names = {code: s["name"] for code, s in data["skills"].items()}
    names_list = [(data.get("course") or {}).get("subject", ""), *names.values()]
    lo, hi = sorted((result.prediction.low, result.prediction.high))
    allowed = allowed_numbers(data) | RULE_NUMBERS | {lo, hi}

    def tidy(where: str, text: str, drop: re.Pattern) -> str:
        """Làm sạch câu chữ, rồi kiểm phần còn lại (số bịa, tên trường sót, emoji)."""
        text = drop_sentences(plain_words(text, names), drop)
        text = drop_repeats(strip_advice(text, STRICT_ADVICE_RE))
        for n in numbers(text, names_list, allowed):
            if n not in allowed:
                errors.append(f"{where}: con số {n:g} trong reason không có trong hồ sơ")
        for ident in sorted(set(IDENT_RE.findall(text))):
            errors.append(f"{where}: viết tiếng Việt, không dùng tên trường '{ident}'")
        errors.extend(text_errors(f"{where} (reason)", text))
        return text

    # Mỗi kỹ năng lấy mục cuối cùng (khi sửa, model hay thêm mục mới thay vì sửa mục cũ)
    latest, unknown = {}, []
    for sk in result.skills:
        sk.skill = skill_code(sk.skill, names)
        if sk.skill in assess:
            latest[sk.skill] = sk
        else:
            unknown.append(sk.skill)
    missing = [code for code in assess if code not in latest]
    if missing:
        errors.append(
            "Còn thiếu đánh giá cho kỹ năng: "
            + ", ".join(missing)
            + "; trường skill phải là mã trong assess: "
            + ", ".join(assess)
        )
        errors += [f"Kỹ năng '{u}': không có trong assess" for u in unknown]

    skills = []
    for i, sk in enumerate(latest.values(), start=1):
        where = f"Kỹ năng {i} ({sk.skill})"
        a, stats = assess[sk.skill], data["skills"][sk.skill]
        if sk.level not in a["allowed_levels"]:
            errors.append(
                f"{where}: level '{sk.level}' không được phép; chọn một trong "
                + ", ".join(a["allowed_levels"])
            )
        error = sk.main_error
        if error not in a["allowed_errors"]:
            adjusted.append(f"{sk.skill}: main_error {error} không có dấu hiệu, đổi thành none")
            error = "none"
        reason = (tidy(where, sk.reason, error_talk()) or rate_sentence(stats)).strip()
        err_note = error_sentence(error, stats)
        if err_note and reason and reason[-1] not in ".!?":
            reason += "."
        skills.append(
            {
                "skill": sk.skill,
                "level": sk.level,
                "confidence": a["confidence"],
                "main_error": error,
                "reason": f"{reason} {err_note}".strip(),
                "evidence": clean_evidence(sk.skill, sk.evidence, facts),
            }
        )
    if not pred["reference_low"] <= lo <= hi <= pred["reference_high"]:
        errors.append(
            f"Dự đoán: khoảng {lo}-{hi} phải nằm trong {pred['reference_low']}-"
            f"{pred['reference_high']}"
        )
    elif hi - lo < pred["min_width"]:
        # Code tự nới khoảng quanh lựa chọn của AI (vẫn trong khoảng tham khảo) thay vì bắt model
        # viết lại cả bài: một lượt sửa với khóa nhiều kỹ năng tốn ngang lượt đầu
        ref_lo, ref_hi, old = pred["reference_low"], pred["reference_high"], (lo, hi)
        need = pred["min_width"] - (hi - lo)
        up = min(ref_hi - hi, (need + 1) // 2)
        hi, need = hi + up, need - up
        down = min(lo - ref_lo, need)
        lo, need = lo - down, need - down
        hi += min(ref_hi - hi, need)
        adjusted.append(f"Dự đoán: khoảng {old[0]}-{old[1]} hẹp quá, nới thành {lo}-{hi}")
    chosen = {sk["main_error"] for sk in skills}
    drop = re.compile(f"{error_talk(chosen).pattern}|tham khảo", re.IGNORECASE)
    reason = tidy("Dự đoán", result.prediction.reason, drop)
    if errors:
        return None, errors

    if not reason:
        reason = f"Tỉ lệ đúng chung của bạn là {pct(pred['overall_rate'])}%."
    return {
        "skills": skills + data["not_enough_data"],
        "prediction": {"low": lo, "high": hi, "reason": reason},
        "reference": pred,
        "adjusted": adjusted,
    }, []


# --- Lưu -------------------------------------------------------------------------------------


def save(db: Session, run: AiRun, result: dict) -> None:
    rows = db.execute(select(Skill.code, Skill.id).where(Skill.course_id == run.course_id))
    ids = dict(rows.all())
    for sk in result["skills"]:
        db.add(
            SkillAssessment(
                run_id=run.id,
                user_id=run.user_id,
                skill_id=ids[sk["skill"]],
                level=sk["level"],
                confidence=sk["confidence"],
                main_error=sk["main_error"],
                reason=sk["reason"].strip(),
                evidence=sk["evidence"],
            )
        )
    p = result["prediction"]
    pred = ScorePrediction(
        run_id=run.id,
        user_id=run.user_id,
        course_id=run.course_id,
        scope="next_practice",
        predicted_low=p["low"],
        predicted_high=p["high"],
        reason=p["reason"].strip(),
    )
    # Mốc tạo theo lúc chụp dữ liệu (started_at) để phiên mở khi AI đang chạy vẫn khớp dự đoán
    if run.started_at is not None:
        pred.created_at = run.started_at
    db.add(pred)


def fake_reply(messages: list[dict]) -> str:
    """AI giả (AI_PROVIDER=fake): lấy thẳng mức tham khảo và khoảng tham khảo."""
    data = json.loads(messages[1]["content"].split("\n", 1)[1])
    skills = [
        {
            "skill": code,
            "level": a["reference_level"],
            "main_error": a["allowed_errors"][-1],
            "reason": "Chế độ AI giả: lấy mức tham khảo của hệ thống.",
            "evidence": [
                {
                    "metric": f"skills.{code}.correct_rate",
                    "value": data["skills"][code]["correct_rate"],
                }
            ],
        }
        for code, a in data["assess"].items()
    ]
    pred = data["prediction"]
    prediction = {
        "low": pred["reference_low"],
        "high": pred["reference_high"],
        "reason": "Chế độ AI giả: khoảng tham khảo của hệ thống.",
    }
    return json.dumps({"skills": skills, "prediction": prediction}, ensure_ascii=False)
