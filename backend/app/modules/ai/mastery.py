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
from datetime import datetime
from statistics import median

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.ai import MAIN_ERRORS, AiRun, ScorePrediction, SkillAssessment
from app.models.content import Skill
from app.modules.ai.checks import (
    STRICT_ADVICE_RE,
    allowed_numbers,
    drop_repeats,
    evidence_errors,
    flatten,
    numbers,
    strip_advice,
    text_errors,
)
from app.modules.profile.builder import build_profile

PROMPT_VERSION = "mastery-v1"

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

SYSTEM_PROMPT = """Bạn là trợ lý đánh giá năng lực trong một hệ thống luyện thi TOEIC.
Bạn nhận HỒ SƠ NĂNG LỰC của một người học dạng JSON. Mọi con số trong hồ sơ do hệ thống tính sẵn
và là nguồn sự thật duy nhất bạn được dùng.

Nhiệm vụ:
1. Với MỖI kỹ năng trong "assess": chọn level trong allowed_levels, chọn main_error trong
   allowed_errors, viết reason 1-2 câu giải thích bằng số liệu, kèm evidence.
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
{levels}

Các kiểu lỗi (main_error):
{errors}

Quy tắc bắt buộc:
1. Chỉ dùng con số có trong hồ sơ, không tự tính. Tỉ lệ 0-1 viết thành phần trăm (0.84 viết 84%).
2. Chọn level khác reference_level thì reason phải nêu lý do có trong notes (ví dụ tỉ lệ đúng gần
   đây).
3. evidence gồm 1-3 chỉ số của chính kỹ năng đó: metric là đường dẫn trong hồ sơ (ví dụ
   "skills.pos_noun.correct_rate"), value là đúng giá trị số trong hồ sơ.
4. main_error là "misconception" thì reason nêu lý do sai trong frequent_wrong_choices; là
   "guessing" thì nêu số câu đoán mò.
5. Khoảng dự đoán được thu hẹp hoặc dịch về một phía so với khoảng tham khảo khi có lý do: hay
   đoán mò, kỹ năng yếu, hoặc tiến bộ gần đây. reason nêu lý do đó.
6. Viết tiếng Việt, gọi người học là "bạn", mỗi câu dưới 35 từ, không dùng emoji, không khuyên.
7. Chỉ trả về JSON đúng mẫu."""

FIX_PROMPT = """Kết quả trên chưa đạt vì:
{errors}
Hãy sửa đúng các lỗi này và trả lại TOÀN BỘ JSON."""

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
                    "reason": {"type": "string"},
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
                "reason": {"type": "string"},
            },
            "required": ["low", "high", "reason"],
        },
    },
    "required": ["skills", "prediction"],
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
    recent = s["recent_correct_rate"]
    if recent is not None and s["recent_answers"] >= RECENT_MIN:
        if recent - rate >= TREND_GAP and i + 1 < len(LEVELS):
            up = LEVELS[i + 1]
            if up != "mastered" or answers >= MASTERED_MIN_ANSWERS:
                allowed.append(up)
                notes.append("tỉ lệ đúng gần đây cao hơn hẳn tỉ lệ chung: được nâng 1 mức")
        if rate - recent >= TREND_GAP and i > 0:
            allowed.append(LEVELS[i - 1])
            notes.append("tỉ lệ đúng gần đây thấp hơn hẳn tỉ lệ chung: được hạ 1 mức")

    errors = ["none"]
    rapid = s["rapid_guesses_excluded"]
    if rapid >= GUESS_MIN and rapid / (answers + rapid) >= GUESS_SHARE:
        errors.append("guessing")
        notes.append(f"{rapid} câu trả lời quá nhanh đã bị loại: có dấu hiệu đoán mò")
    rw = s["repeated_wrong"]
    if (
        rw["questions"] >= MISCONCEPTION_MIN_QUESTIONS
        and rw["same_choice"] / rw["questions"] >= MISCONCEPTION_SHARE
    ):
        errors.append("misconception")
        notes.append("câu sai lặp lại đều chọn cùng một đáp án sai: có dấu hiệu hiểu sai khái niệm")
    easy = s["by_difficulty"].get("1", {"answers": 0, "correct": 0})
    easy_wrong = easy["answers"] - easy["correct"]
    if (
        rate >= CARELESS_RATE
        and easy_wrong >= CARELESS_MIN
        and easy_wrong / easy["answers"] >= 1 - rate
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


def reference_prediction(p: dict) -> dict:
    """Khoảng % đúng tham khảo của phiên tới: tỉ lệ đúng ước tính ± 1 độ lệch chuẩn."""
    rated = [s for s in p["skills"] if s["answers"]]
    total = sum(s["answers"] for s in rated)
    overall = sum(s["correct_rate"] * s["answers"] for s in rated) / total if total else 0.0
    done = [s for s in p["recent_sessions"] if s["end"] == "submitted" and s["total"]]
    base = overall
    recent = None
    if len(done) >= 2:
        recent = sum(s["correct"] for s in done) / sum(s["total"] for s in done)
        base = (overall + recent) / 2
    sizes = [s["total"] for s in p["recent_sessions"] if s["total"]]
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
    p = build_profile(db, run.user_id, run.course_id, now=now)
    ready = [s for s in p["skills"] if s["sample"] == "ok"]
    if not ready:
        return None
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
        "today": p["today"],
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
    # Kỹ năng chưa đủ dữ liệu do code ghi, không đưa cho AI để khỏi rối
    shown = {k: v for k, v in data.items() if k != "not_enough_data"}
    profile = json.dumps(shown, ensure_ascii=False, separators=(",", ":"))
    return [
        {"role": "system", "content": SYSTEM_PROMPT.format(levels=levels, errors=errors)},
        {"role": "user", "content": f"HỒ SƠ NĂNG LỰC:\n{profile}"},
    ]


def fix_message(errors: list[str]) -> str:
    return FIX_PROMPT.format(errors="\n".join(f"- {e}" for e in errors))


# --- Hậu kiểm --------------------------------------------------------------------------------


def check(raw: str, data: dict) -> tuple[dict | None, list[str]]:
    """Kiểm kết quả của AI. Trả về (kết quả đã chuẩn hoá kèm phần code tự ghi, danh sách lỗi)."""
    try:
        result = Result.model_validate_json(raw)
    except ValidationError as e:
        errs = [
            f"Sai mẫu JSON ở {'.'.join(map(str, x['loc'])) or 'gốc'}: {x['msg']}"
            for x in e.errors()[:5]
        ]
        return None, errs

    errors: list[str] = []
    assess = data["assess"]
    facts = flatten(data)
    pred = data["prediction"]
    allowed = allowed_numbers(data) | {result.prediction.low, result.prediction.high}
    seen: set[str] = set()
    for i, sk in enumerate(result.skills, start=1):
        where = f"Kỹ năng {i} ({sk.skill})"
        if sk.skill not in assess:
            errors.append(f"{where}: không có trong assess; chỉ đánh giá {', '.join(assess)}")
            continue
        if sk.skill in seen:
            errors.append(f"{where}: kỹ năng này đã đánh giá ở trên")
        seen.add(sk.skill)
        a = assess[sk.skill]
        if sk.level not in a["allowed_levels"]:
            errors.append(
                f"{where}: level '{sk.level}' không được phép; chọn một trong "
                + ", ".join(a["allowed_levels"])
            )
        if sk.main_error not in a["allowed_errors"]:
            errors.append(
                f"{where}: main_error '{sk.main_error}' không có dấu hiệu trong số liệu; chọn một"
                " trong " + ", ".join(a["allowed_errors"])
            )
        errors += evidence_errors(where, sk.evidence, facts)
        if not any(ev.metric.startswith(f"skills.{sk.skill}.") for ev in sk.evidence):
            errors.append(
                f"{where}: evidence phải có chỉ số của chính kỹ năng (skills.{sk.skill}.…)"
            )
        for n in numbers(sk.reason):
            if n not in allowed:
                errors.append(f"{where}: con số {n:g} trong reason không có trong hồ sơ")
        errors += text_errors(f"{where} (reason)", sk.reason)
    missing = [code for code in assess if code not in seen]
    if missing:
        errors.append("Còn thiếu đánh giá cho kỹ năng: " + ", ".join(missing))

    lo, hi = result.prediction.low, result.prediction.high
    if not pred["reference_low"] <= lo <= hi <= pred["reference_high"]:
        errors.append(
            f"Dự đoán: khoảng {lo}-{hi} phải nằm trong {pred['reference_low']}-"
            f"{pred['reference_high']} và low không lớn hơn high"
        )
    elif hi - lo < pred["min_width"]:
        errors.append(f"Dự đoán: khoảng {lo}-{hi} hẹp quá, high - low phải từ {pred['min_width']}")
    for n in numbers(result.prediction.reason):
        if n not in allowed:
            errors.append(f"Dự đoán: con số {n:g} trong reason không có trong hồ sơ")
    errors += text_errors("Dự đoán (reason)", result.prediction.reason)
    if errors:
        return None, errors

    skills = [
        {
            "skill": sk.skill,
            "level": sk.level,
            "confidence": assess[sk.skill]["confidence"],
            "main_error": sk.main_error,
            # Model 7B hay chêm lời khuyên: code tự bỏ các câu đó
            "reason": drop_repeats(strip_advice(sk.reason, STRICT_ADVICE_RE)),
            "evidence": {ev.metric: ev.value for ev in sk.evidence},
        }
        for sk in result.skills
    ]
    return {
        "skills": skills + data["not_enough_data"],
        "prediction": {
            "low": lo,
            "high": hi,
            "reason": drop_repeats(strip_advice(result.prediction.reason, STRICT_ADVICE_RE)),
        },
        "reference": pred,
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
    db.add(
        ScorePrediction(
            run_id=run.id,
            user_id=run.user_id,
            course_id=run.course_id,
            scope="next_practice",
            predicted_low=p["low"],
            predicted_high=p["high"],
            reason=p["reason"].strip(),
        )
    )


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
