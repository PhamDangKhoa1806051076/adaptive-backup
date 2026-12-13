"""Việc AI đầu tiên: phân tích hành vi học tập từ hồ sơ người học.

Code là thư ký, AI là cố vấn:
- Code đếm, tính và so mức tham khảo thành các tín hiệu kèm ngữ cảnh; tín hiệu nào có chi tiết giảm
  nhẹ thật trong số liệu thì cho phép bác.
- AI giữ hoặc bác tín hiệu, xếp mức độ, nêu nguyên nhân có thể, điều bị ảnh hưởng và gợi ý.
- Code kiểm lại trước khi lưu: đúng mẫu, mọi tín hiệu đều được xét, bằng chứng là chỉ số thật với
  đúng giá trị, không có con số nào ngoài hồ sơ.
Nghỉ học lâu (inactive) do code tính lúc mở trang, không qua AI.
"""

import json
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.ai import INSIGHT_KINDS, SEVERITIES, AiRun, BehaviorInsight
from app.models.content import Course
from app.modules.ai.checks import (
    SENTENCE_RE,
    allowed_numbers,
    day_part_errors,
    drop_repeats,
    evidence_errors,
    flatten,
    numbers,
    percents,
    strip_advice,
    text_errors,
)
from app.modules.ai.client import model_for
from app.modules.ai.thresholds import DEFAULT_THRESHOLDS, BehaviorThresholds, thresholds_for
from app.modules.content.course_config import parse_course_config
from app.modules.profile.builder import build_profile
from app.modules.profile.fingerprint import data_fingerprint

PROMPT_VERSION = "behavior-v8"
# Ít hơn chừng này câu trong 30 ngày thì không gọi AI: chưa đủ dữ liệu để nhận xét cách học
MIN_ANSWERS = DEFAULT_THRESHOLDS.min_answers
MAX_INSIGHTS = 3
MAX_SKILLS = 8  # số kỹ năng, số bài đưa cho AI: câu lệnh không dài theo khóa
MAX_LESSONS = 5
MIN_SKILL_SAMPLE = 5
STRONG_SKILL_RATE = 0.8  # kỹ năng đủ dữ liệu và đúng từ mức này trở lên là điểm tốt
IDLE_SEC = 60  # ngưỡng treo màn hình ở frontend (useLessonTracker, trang làm bài)
SUGGESTION_FREE_MAX = 30  # gợi ý được nêu thời lượng, số câu nhỏ ("làm 10 câu trong 15 phút")

KIND_INFO = {
    "guessing": "đoán mò: nhiều câu trả lời quá nhanh",
    "rushing": "làm vội: thời gian trả lời rất ngắn",
    "slow_pace": "làm chậm, hay dùng gợi ý hoặc đổi đáp án",
    "abandoning": "hay bỏ dở phiên làm bài hoặc bỏ qua câu",
    "skipping_video": "rời bài khi xem video chưa hết",
    "distracted": "xao nhãng: hay rời tab hoặc treo màn hình khi học",
    "cramming": "học dồn: gần hết thời gian trong tuần nằm ở một ngày",
    "irregular": "học thất thường: ít ngày học, hoặc hay học khuya",
}
# inactive do code tính lúc mở trang; other giữ lại trong database cho dữ liệu cũ
assert set(KIND_INFO) == set(INSIGHT_KINDS) - {"inactive", "other"}

# Điểm tốt có số liệu, để nhận xét chung không khen chung chung: (chỉ số, phép so, mức, điểm tốt)
STRENGTH_RULES: tuple[tuple[str, str, float, str], ...] = (
    ("activity.active_days_7d", ">=", 4, "học đều trong tuần"),
    ("behavior.abandon_rate_30d", "<=", 0.1, "làm hết gần như mọi phiên"),
    ("behavior.rapid_guess_rate", "<=", 0.05, "hầu như không đoán mò"),
    ("behavior.focus_lost_per_session", "<=", 0.2, "ít rời tab khi làm bài"),
)
OPS = {
    ">=": lambda v, ref: v >= ref,
    ">": lambda v, ref: v > ref,
    "<=": lambda v, ref: v <= ref,
    "<": lambda v, ref: v < ref,
}

SYSTEM_PROMPT = """Bạn là cố vấn học tập trong hệ thống dạy khóa "<<SUBJECT>>".
Bạn nhận HỒ SƠ HÀNH VI của một người học dạng JSON. Mọi con số do hệ thống tính sẵn và là nguồn sự
thật duy nhất bạn được dùng.

Nhiệm vụ: nhận xét CÁCH HỌC (không chấm năng lực). Với mỗi phần tử trong "signals", bạn quyết định:
- GIỮ: đưa vào insights (tối đa 3, quan trọng nhất trước), hoặc
- BÁC: đưa vào dismissed_signals, chỉ khi dismissible = true.
Mỗi tín hiệu chỉ nằm ở MỘT trong hai danh sách, không vừa giữ vừa bác.
dismissible = true nghĩa là hệ thống đã thấy chi tiết giảm nhẹ, ghi ở dismiss_with. Đọc giá trị
đó: nếu nó giải thích được vì sao chỉ số vượt mức mà không hại việc học (trả lời nhanh nhưng vẫn
đúng rất cao là đã vững; học dồn khi chỉ còn vài ngày là thi là ôn nước rút) thì BÁC. Chỉ giữ khi
số liệu khác trong hồ sơ cho thấy vấn đề vẫn gây hại. dismissible = false thì luôn giữ.

Ý nghĩa các trường:
- behavior: 30 ngày gần nhất. rapid_guess_rate: tỉ lệ câu trả lời nhanh hơn
  definitions.rapid_guess_sec giây (đoán mò); skip_rate: bỏ qua câu; answer_change_rate: đổi đáp án;
  hint_rate: mở gợi ý; median_answer_sec: thời gian trả lời trung vị; ..._standalone là câu không
  kèm đoạn văn, ..._passage là câu có đoạn văn; overall_correct_rate: tỉ lệ đúng đã bỏ câu đoán mò;
  abandon_rate_30d: phiên bỏ dở hoặc bỏ quên; focus_lost_per_session, idle_per_session: số lần rời
  tab, treo màn hình mỗi phiên; lesson_..._per_view: như vậy mỗi lần mở bài học;
  left_lessons_watched_percent: phần video đã xem ở các bài đã rời; video_seeks: số lần tua;
  late_night_share: phần câu làm buổi khuya; time_of_day: số câu theo buổi; late_session: nửa đầu
  so với nửa cuối phiên.
- activity: days_since_last_active: số ngày từ lần học cuối; active_days_7d: số ngày có học trong
  tuần; sessions_7d: số phiên trong tuần; max_day_share_7d: phần thời gian tuần nằm ở ngày nhiều
  nhất; returned_after_gap_days: vừa học lại sau chừng này ngày nghỉ.
- skills: cách làm bài ở từng kỹ năng trong 30 ngày. lessons: bài đã rời mà xem ít nhất.
- week: chỉ số đổi rõ giữa tuần trước (prev) và tuần này (now).
- recent_sessions: các phiên gần nhất; rapid_guesses là số câu đoán mò trong phiên.
- goal: mục tiêu phần trăm đúng, số ngày còn lại tới kỳ thi.
- signals: metrics là chỉ số vượt mức tham khảo; context là số liệu liên quan để giải thích;
  hard = true là vấn đề nặng, bắt buộc giữ.
- strengths: các điểm tốt có số liệu.
- learner_feedback: lần trước người học phản hồi nhận định chưa đúng. Chỉ để viết khéo hơn; số liệu
  vẫn quyết định.
- previous_kinds: các vấn đề lần phân tích trước đã nêu.

Các loại (kind):
<<KINDS>>

Quy tắc bắt buộc:
1. Chỉ dùng con số có trong hồ sơ, không tự tính. Tỉ lệ 0–1 viết thành phần trăm (0.45 viết 45%).
2. evidence gồm 1–4 chỉ số, metric là đường dẫn nối bằng dấu chấm lấy từ metrics hoặc context của
   tín hiệu đó, value là đúng giá trị trong hồ sơ; insights cần ít nhất một chỉ số trong metrics.
3. Mỗi tín hiệu xuất hiện đúng một lần, ở insights hoặc dismissed_signals. signals rỗng thì cả hai
   đều rỗng.
4. severity: "high" khi vượt xa mức tham khảo hoặc đe dọa mục tiêu, "medium" khi nên sửa sớm, "low"
   khi chỉ cần lưu ý.
5. summary: mô tả vấn đề bằng số liệu, đúng chiều của tín hiệu. cause: nguyên nhân CÓ THỂ, dựa vào
   context, phải viết "có thể". impact: kỹ năng hoặc mục tiêu bị ảnh hưởng. suggestion: một việc cụ
   thể làm được ngay.
6. Nhận xét chung (summary ngoài cùng): 1–2 câu chỉ mô tả, không khuyên. Nêu 1–2 điểm tốt trong
   strengths (nếu có) và vấn đề quan trọng nhất (nếu có).
7. Viết tiếng Việt, gọi người học là "bạn", mỗi câu dưới 35 từ, không emoji, không chép tên trường.
8. Chỉ trả về JSON đúng mẫu.

Ví dụ giữ (số trong ví dụ không dùng lại):
{"kind":"guessing","evidence":[{"metric":"behavior.rapid_guess_rate","value":0.46}],
"severity":"high","summary":"46% câu của bạn được trả lời quá nhanh.","cause":"Có thể do phiên dài:
nửa cuối phiên bạn đoán nhiều hơn.","impact":"Kết quả luyện chưa phản ánh đúng sức của bạn.",
"suggestion":"Ở phiên tới, đọc hết câu rồi mới chọn."}
Ví dụ bác:
{"kind":"rushing","evidence":[{"metric":"behavior.overall_correct_rate","value":0.92}],
"reason":"Bạn trả lời nhanh nhưng đúng 92%, cho thấy đã vững chứ không làm vội."}"""

FIX_PROMPT = """Kết quả trên chưa đạt vì:
{errors}
Sửa trực tiếp các mục bị lỗi, giữ nguyên mục đã đúng, không thêm mục trùng. Trả lại TOÀN BỘ JSON."""

FEEDBACK_INFO = {
    "not_true": "không đúng với mình",
    "already_fixed": "đã sửa rồi",
    "special_reason": "có lý do riêng",
    "unclear": "không hiểu nhận định",
}


class _Strict(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class Evidence(_Strict):
    metric: str = Field(min_length=1, max_length=120)
    value: float


class Insight(_Strict):
    kind: str
    evidence: list[Evidence] = Field(min_length=1, max_length=4)
    severity: str
    summary: str = Field(min_length=1, max_length=400)
    cause: str = Field(min_length=1, max_length=400)
    impact: str = Field(min_length=1, max_length=400)
    suggestion: str = Field(min_length=1, max_length=400)


class DismissedSignal(_Strict):
    kind: str
    evidence: list[Evidence] = Field(min_length=1, max_length=4)
    reason: str = Field(min_length=1, max_length=400)


class Result(_Strict):
    insights: list[Insight] = Field(max_length=MAX_INSIGHTS)
    dismissed_signals: list[DismissedSignal] = Field(default_factory=list)
    summary: str = Field(min_length=1, max_length=600)


def schema(data: dict) -> dict:
    """Khuôn đầu ra cho đúng dữ liệu này: chỉ chọn được loại và chỉ số có thật trong tín hiệu."""
    found = data["signals"]
    kinds = [s["kind"] for s in found]
    soft = [s["kind"] for s in found if s["dismissible"]]
    metrics = sorted({x["metric"] for s in found for x in (*s["metrics"], *s["context"])})
    text = {"type": "string", "maxLength": 400}
    evidence = {
        "type": "array",
        "minItems": 1,
        "maxItems": 4,
        "items": {
            "type": "object",
            "properties": {
                "metric": {"type": "string", "enum": metrics or ["none"]},
                "value": {"type": "number"},
            },
            "required": ["metric", "value"],
        },
    }

    def items(allowed: list[str], properties: dict, limit: int) -> dict:
        props = {
            "kind": {"type": "string", "enum": allowed or ["none"]},
            "evidence": evidence,
            **properties,
        }
        return {
            "type": "array",
            "maxItems": min(limit, len(allowed)),
            "items": {"type": "object", "properties": props, "required": list(props)},
        }

    return {
        "type": "object",
        "properties": {
            "insights": items(
                kinds,
                {
                    "severity": {"type": "string", "enum": list(SEVERITIES)},
                    "summary": text,
                    "cause": text,
                    "impact": text,
                    "suggestion": text,
                },
                MAX_INSIGHTS,
            ),
            "dismissed_signals": items(soft, {"reason": text}, len(soft)),
            "summary": text,
        },
        "required": ["insights", "dismissed_signals", "summary"],
    }


# --- Đầu vào ---------------------------------------------------------------------------------


def last_result(db: Session, user_id: int, course_id: int) -> AiRun | None:
    """Lần phân tích gần nhất có kết quả thật (bỏ lần chấm thử, AI giả, lần chưa đủ dữ liệu)."""
    return db.scalar(
        select(AiRun)
        .where(
            AiRun.user_id == user_id,
            AiRun.course_id == course_id,
            AiRun.task == "behavior",
            AiRun.status.in_(("ok", "fixed")),
            AiRun.trigger != "eval",
            AiRun.model != "fake",
            AiRun.input.is_not(None),
        )
        .order_by(AiRun.id.desc())
        .limit(1)
    )


def behavior_fingerprint(
    db: Session, user_id: int, course_id: int, now: datetime | None = None
) -> str:
    """Không đổi nghĩa là phân tích lại cũng đọc đúng dữ liệu cũ."""
    model = "fake" if settings.AI_PROVIDER == "fake" else model_for("behavior")
    # Chỉ "chưa đúng" mới vào prompt (_previous); bấm "đúng với mình" thì không có gì mới để đọc
    feedback = db.execute(
        select(func.count(), func.max(BehaviorInsight.feedback_at)).where(
            BehaviorInsight.user_id == user_id,
            BehaviorInsight.course_id == course_id,
            BehaviorInsight.user_feedback == "disagree",
        )
    ).one()
    return data_fingerprint(db, user_id, course_id, now, PROMPT_VERSION, model, feedback)


def _previous(db: Session, run: AiRun) -> tuple[list[str], list[dict]]:
    """Các loại đã nêu và phản hồi "chưa đúng" ở lần trước. Chỉ dùng mã lý do chọn sẵn: ghi chú tự
    do của người học không được vào prompt (chèn lệnh, biến số họ gõ thành số hợp lệ)."""
    last = last_result(db, run.user_id, run.course_id)
    if last is None:
        return [], []
    rows = db.scalars(
        select(BehaviorInsight)
        .where(BehaviorInsight.run_id == last.id)
        .order_by(BehaviorInsight.id)
    ).all()
    feedback = [
        {"kind": r.kind, "reason": FEEDBACK_INFO[r.feedback_reason_code or "not_true"]}
        for r in rows
        if r.user_feedback == "disagree"
    ]
    return [r.kind for r in rows], feedback


def build_input(db: Session, run: AiRun, now: datetime | None = None) -> dict | None:
    """Phần hồ sơ AI cần đọc; None nếu chưa đủ dữ liệu trong 30 ngày (khi đó không gọi AI)."""
    # Lấy trước khi đọc dữ liệu: lỡ có dữ liệu mới chen vào thì lần sau vẫn được phân tích lại
    fingerprint = behavior_fingerprint(db, run.user_id, run.course_id, now)
    p = build_profile(db, run.user_id, run.course_id, now=now)
    if p["behavior"]["answers"] < MIN_ANSWERS:
        return None
    course = db.get(Course, run.course_id)
    config = parse_course_config(course.config).ai
    names = {s["skill"]: s["name"] for s in p["skills"]}
    behavior = {k: v for k, v in p["behavior"].items() if k not in ("window_days", "by_skill")}
    by_skill = sorted(
        p["behavior"]["by_skill"].items(), key=lambda item: (-item[1]["answers"], item[0])
    )
    # Cùng nhóm bài với left_lessons_watched_percent: đã rời và có đụng tới trong cửa sổ
    left = [
        x for x in p["lessons"] if x["left"] and x["in_window"] and x["watched_percent"] is not None
    ]
    left.sort(key=lambda x: (x["watched_percent"], x["lesson"]))
    if behavior["left_lessons"] == 0:  # khóa không video, hoặc chưa rời bài nào
        for k in ("left_lessons_watched_percent", "avg_video_watched_percent", "video_seeks"):
            behavior.pop(k)
        left = []
    previous_kinds, feedback = _previous(db, run)
    data = {
        "_fingerprint": fingerprint,
        "today": p["today"],
        "course": {"code": course.code, "subject": config.subject or course.title},
        "definitions": {
            "rapid_guess_sec": (config.rapid_guess_ms or settings.RAPID_GUESS_MS) / 1000,
            "idle_sec": IDLE_SEC,
            "window_days": p["behavior"]["window_days"],
            "time_of_day_hours": {
                "sang": [5, 12],
                "chieu": [12, 18],
                "toi": [18, 23],
                "khuya": [23, 5],
            },
        },
        "goal": p["goal"],
        # Số phiên từ trước tới nay không dùng để xét hành vi hiện tại
        "activity": {k: v for k, v in p["activity"].items() if k != "sessions"},
        "behavior": behavior,
        "week": {
            c["metric"]: {k: c[k] for k in ("prev", "now", "n_prev", "n_now", "trend", "better")}
            for c in p["week_compare"]
        },
        "skills": {
            code: {
                "name": names[code],
                "sample": "ok" if stats["answers"] >= MIN_SKILL_SAMPLE else "low",
                **stats,
            }
            for code, stats in by_skill[:MAX_SKILLS]
        },
        "lessons": {
            x["lesson"]: {
                "title": x["title"],
                "state": x["state"],
                "completed_via": x["completed_via"],
                "watched_percent": x["watched_percent"],
            }
            for x in left[:MAX_LESSONS]
        },
        "recent_sessions": p["recent_sessions"],
        "previous_kinds": previous_kinds,
        "learner_feedback": feedback,
    }
    data["signals"] = signals(data, thresholds_for(config))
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


class _Signals:
    """Gom tín hiệu theo loại, mỗi loại một phần tử."""

    def __init__(self, facts: dict[str, object]) -> None:
        self.facts = facts
        self.out: dict[str, dict] = {}

    def get(self, metric: str):
        return self.facts.get(metric)

    def enough(self, metric: str, minimum: float) -> bool:
        return (self.get(metric) or 0) >= minimum

    def add(self, kind: str, metric: str, op: str, ref: float) -> bool:
        value = self.get(metric)
        if value is None or not OPS[op](value, ref):
            return False
        sig = self.out.setdefault(
            kind,
            {
                "kind": kind,
                "metrics": [],
                "context": [],
                "hard": False,
                "dismissible": False,
                "dismiss_with": [],
            },
        )
        sig["metrics"].append(
            {"metric": metric, "value": value, "reference": f"{op} {ref:g}", "limit": ref}
        )
        return True

    def context(self, kind: str, *metrics: str) -> None:
        sig = self.out[kind]
        have = {x["metric"] for x in (*sig["metrics"], *sig["context"])}
        for m in metrics:
            if m not in have and self.get(m) is not None:
                sig["context"].append({"metric": m, "value": self.get(m)})

    def allow_dismiss(self, kind: str, *metrics: str) -> None:
        """Có chi tiết giảm nhẹ thật: AI được bác, nhưng phải dẫn một trong các chỉ số này."""
        sig = self.out[kind]
        if sig["hard"]:
            return
        self.context(kind, *metrics)
        sig["dismissible"] = True
        sig["dismiss_with"] += [m for m in metrics if m not in sig["dismiss_with"]]


# Chỉ số 30 ngày -> tên trong nhóm week, để AI nêu được "so với tuần trước"
WEEK_OF = {
    "behavior.rapid_guess_rate": "rapid_guess_rate",
    "behavior.abandon_rate_30d": "abandon_rate",
    "behavior.skip_rate": "skip_rate",
    "behavior.hint_rate": "hint_rate",
    "behavior.answer_change_rate": "answer_change_rate",
    "behavior.focus_lost_per_session": "focus_lost_per_session",
}


def _add_common_context(s: _Signals, data: dict) -> None:
    """Số liệu để nêu ảnh hưởng (kỹ năng yếu nhất, kết quả chung) và thay đổi so với tuần trước."""
    weakest = min(
        (
            (v["correct_rate"], code)
            for code, v in data.get("skills", {}).items()
            if v.get("correct_rate") is not None and v.get("sample") == "ok"
        ),
        default=None,
    )
    for kind, sig in s.out.items():
        s.context(kind, "behavior.overall_correct_rate")
        if weakest:
            s.context(kind, f"skills.{weakest[1]}.correct_rate")
        for x in list(sig["metrics"]):
            if x["metric"] in WEEK_OF:
                week = f"week.{WEEK_OF[x['metric']]}"
                s.context(kind, f"{week}.prev", f"{week}.now")


def signals(data: dict, t: BehaviorThresholds = DEFAULT_THRESHOLDS) -> list[dict]:
    """Các loại vấn đề có chỉ số vượt mức tham khảo, đủ cỡ mẫu, kèm ngữ cảnh để AI cân nhắc."""
    s = _Signals(flatten(data))
    b, a = "behavior.", "activity."
    correct = b + "overall_correct_rate"
    strong = s.enough(correct, t.strong_correct_rate)
    days_left = s.get("goal.days_left")
    exam_near = days_left is not None and 0 <= days_left <= t.exam_near_days
    many_answers = s.enough(b + "answers", t.min_answers)

    def improved(metric: str, limit: float) -> str | None:
        """Tuần này đã xuống dưới mức tham khảo."""
        now = s.get(f"week.{metric}.now")
        ok = now is not None and s.get(f"week.{metric}.trend") == "down" and now < limit
        return f"week.{metric}.now" if ok else None

    if s.enough(b + "answered", t.min_answers) and s.add(
        "guessing", b + "rapid_guess_rate", ">=", t.rapid_guess_rate
    ):
        sig = s.out["guessing"]
        sig["hard"] = s.get(b + "rapid_guess_rate") >= t.hard_rapid_guess_rate
        worst = max(
            (
                (v["rapid_guess_rate"], code)
                for code, v in data.get("skills", {}).items()
                if v.get("rapid_guess_rate") is not None and v.get("sample") == "ok"
            ),
            default=None,
        )
        if worst:
            s.context(
                "guessing",
                f"skills.{worst[1]}.rapid_guess_rate",
                f"skills.{worst[1]}.correct_rate",
            )
        s.context(
            "guessing",
            b + "late_session.first_half_rapid_rate",
            b + "late_session.second_half_rapid_rate",
            correct,
        )
        if m := improved("rapid_guess_rate", t.rapid_guess_rate):
            s.allow_dismiss("guessing", m)

    if s.enough(b + "answers_standalone", t.min_answers):
        median = b + "median_answer_sec_standalone"
        if s.add("rushing", median, "<", t.rush_sec):
            s.context("rushing", correct)
            if strong:
                s.allow_dismiss("rushing", correct)
        s.add("slow_pace", median, ">", t.slow_sec)
    if many_answers:
        s.add("slow_pace", b + "hint_rate", ">=", t.hint_rate)
        s.add("slow_pace", b + "answer_change_rate", ">=", t.answer_change_rate)
    if "slow_pace" in s.out:
        s.context("slow_pace", correct, "goal.days_left")
        if strong and not exam_near:
            s.allow_dismiss("slow_pace", correct)

    if s.enough(b + "finished_sessions", t.min_sessions):
        s.add("abandoning", b + "abandon_rate_30d", ">=", t.abandon_rate)
    if many_answers:
        s.add("abandoning", b + "skip_rate", ">=", t.skip_rate)
    if "abandoning" in s.out:
        sig = s.out["abandoning"]
        sig["hard"] = s.enough(b + "finished_sessions", t.min_sessions) and s.enough(
            b + "abandon_rate_30d", t.hard_abandon_rate
        )
        s.context("abandoning", b + "finished_sessions", "goal.daily_minutes", correct)
        over = {x["metric"] for x in sig["metrics"]}
        # Vượt ở chỉ số nào thì tuần này phải đã giảm ở đúng chỉ số đó
        week = {
            b + "abandon_rate_30d": improved("abandon_rate", t.abandon_rate),
            b + "skip_rate": improved("skip_rate", t.skip_rate),
        }
        if all(week[m] for m in over):
            s.allow_dismiss("abandoning", *(week[m] for m in sorted(over)))

    if s.enough(b + "left_lessons", t.min_left_lessons) and s.add(
        "skipping_video", b + "left_lessons_watched_percent", "<", t.video_watched_min
    ):
        for code, lesson in data.get("lessons", {}).items():
            if lesson["watched_percent"] < t.video_watched_min:
                s.context("skipping_video", f"lessons.{code}.watched_percent")
        s.context("skipping_video", b + "video_seeks", correct)
        if strong:
            s.allow_dismiss("skipping_video", correct)

    if s.enough(b + "practice_sessions", t.min_sessions):
        s.add("distracted", b + "focus_lost_per_session", ">=", t.focus_lost_per_session)
        s.add("distracted", b + "idle_per_session", ">=", t.idle_per_session)
    if s.enough(b + "lesson_views", t.min_lesson_views):
        s.add("distracted", b + "lesson_focus_lost_per_view", ">=", t.lesson_focus_lost_per_view)
        s.add("distracted", b + "lesson_idle_per_view", ">=", t.lesson_idle_per_view)
    if "distracted" in s.out:
        s.context("distracted", correct, b + "practice_sessions")
        if strong:
            s.allow_dismiss("distracted", correct)

    # Nhịp học: chỉ xét khi đã học đủ lâu, và không phải đang nghỉ hẳn (code báo riêng)
    known = s.enough(a + "days_since_first_active", t.min_days_known)
    inactive = s.enough(a + "days_since_last_active", t.inactive_days)
    days = s.get(a + "active_days_7d")
    if known and not inactive and days is not None and 1 <= days <= t.few_days:
        volume = s.enough(a + "sessions_7d", t.cram_sessions) or s.enough(
            a + "max_day_minutes_7d", t.cram_minutes
        )
        if volume and s.add("cramming", a + "max_day_share_7d", ">=", t.cram_share):
            s.add("cramming", a + "active_days_7d", "<=", t.few_days)
            s.context("cramming", a + "sessions_7d", a + "max_day_minutes_7d", "goal.daily_minutes")
            s.context("cramming", "goal.days_left")
            if exam_near:
                s.allow_dismiss("cramming", "goal.days_left")
        else:
            s.add("irregular", a + "active_days_7d", "<=", t.few_days)
    few_days = "irregular" in s.out
    late = many_answers and s.add("irregular", b + "late_night_share", ">=", t.late_night_share)
    if "irregular" in s.out:
        s.context("irregular", a + "returned_after_gap_days", correct)
        returned = s.get(a + "returned_after_gap_days") is not None
        # Mỗi lý do đều phải có chi tiết giảm nhẹ: vừa quay lại (ít ngày), vẫn học tốt (học khuya)
        if (returned or not few_days) and (strong or not late):
            if few_days:
                s.allow_dismiss("irregular", a + "returned_after_gap_days")
            if late:
                s.allow_dismiss("irregular", correct)
    _add_common_context(s, data)
    return list(s.out.values())


def messages(data: dict) -> list[dict]:
    kinds = "\n".join(f"- {k}: {v}" for k, v in KIND_INFO.items())
    system = SYSTEM_PROMPT.replace("<<SUBJECT>>", data["course"]["subject"])
    shown = {k: v for k, v in data.items() if not k.startswith("_")}
    profile = json.dumps(shown, ensure_ascii=False, separators=(",", ":"))
    return [
        {"role": "system", "content": system.replace("<<KINDS>>", kinds)},
        {"role": "user", "content": f"HỒ SƠ HÀNH VI:\n{profile}"},
    ]


def fix_message(errors: list[str]) -> str:
    return FIX_PROMPT.format(errors="\n".join(f"- {e}" for e in errors))


# --- Hậu kiểm --------------------------------------------------------------------------------

CONCERN_WORDS = ("tuy nhiên", "nhưng", "làm giảm", "ảnh hưởng")
NO_ISSUE_SUMMARY = "Chưa thấy điểm nào đáng lo trong cách học của bạn."
HEDGES = ("có thể", "có lẽ", "dường như")


def tidy_summary(text: str, has_insights: bool) -> str:
    """Làm sạch nhận xét chung: bỏ câu khuyên, từ lặp; không giữ vấn đề nào thì bỏ câu chê."""
    text = drop_repeats(strip_advice(text))
    if has_insights:
        return text
    kept = [
        x for x in SENTENCE_RE.split(text) if x and not any(w in x.lower() for w in CONCERN_WORDS)
    ]
    return " ".join(kept) if kept else NO_ISSUE_SUMMARY


def hedge(text: str) -> str:
    """Nguyên nhân chỉ là phỏng đoán: thiếu chữ "có thể" thì thêm vào."""
    if any(w in text.lower() for w in HEDGES):
        return text
    return f"Có thể {text[0].lower()}{text[1:]}"


def _names(data: dict) -> list[str]:
    """Tên riêng có thể chứa số ("Part 5"), không phải số liệu."""
    return [
        data.get("course", {}).get("subject", ""),
        *(x["name"] for x in data.get("skills", {}).values() if "name" in x),
        *(x["title"] for x in data.get("lessons", {}).values() if "title" in x),
    ]


FACT_KEYS = ("goal", "activity", "behavior", "week", "skills", "lessons")


def _settle_conflicts(result: Result, found: dict[str, dict]) -> None:
    """Model nhỏ hay vừa giữ vừa bác cùng một tín hiệu. Bắt sửa lại thì nó thường xoá mục bác và
    giữ nhận định, tức là bỏ chính lập luận giảm nhẹ nó vừa viết. Code tự phân xử, không tốn lượt
    sửa: tín hiệu bác được (dismissible) thì theo mục bác, không thì theo mục giữ. Mục bác vẫn qua
    hậu kiểm như thường (thiếu chỉ số giảm nhẹ thì code tự thêm, xem check).
    """
    both = {x.kind for x in result.insights} & {x.kind for x in result.dismissed_signals}
    if not both:
        return
    dismiss = {k for k in both if found.get(k, {}).get("dismissible")}
    result.insights = [x for x in result.insights if x.kind not in dismiss]
    result.dismissed_signals = [
        x for x in result.dismissed_signals if x.kind not in both or x.kind in dismiss
    ]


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
    found = {s["kind"]: s for s in data.get("signals", [])}
    facts = flatten({k: data[k] for k in FACT_KEYS if data.get(k) is not None})
    allowed = allowed_numbers(
        {k: data[k] for k in (*FACT_KEYS, "definitions", "recent_sessions") if k in data}
    )
    # Mức tham khảo của tín hiệu cũng được nhắc ("vượt mức 15%")
    for s in found.values():
        for x in s["metrics"]:
            allowed |= allowed_numbers({x["metric"]: x["limit"]})
    names = _names(data)
    seen: set[str] = set()
    _settle_conflicts(result, found)

    # Phần trăm trong một mục phải thuộc chính tín hiệu đó: số có thật ở chỉ số khác mà gán sang
    # thì vẫn là sai
    percent_allowed: dict[str, set[float]] = {}
    for kind, s in found.items():
        own = {x["metric"]: x["value"] for x in (*s["metrics"], *s["context"])}
        limits = {x["metric"]: x["limit"] for x in s["metrics"]}
        goal = {"goal": (data.get("goal") or {}).get("target_percent")}
        percent_allowed[kind] = set().union(
            *(allowed_numbers(d, free=()) for d in (own, limits, goal))
        )

    def check_text(where: str, text: str, extra_max: float = -1, kind: str | None = None) -> None:
        for n in percents(text, names):
            if kind in percent_allowed and n not in percent_allowed[kind]:
                errors.append(f"{where}: {n:g}% không phải số liệu của tín hiệu '{kind}'")
        for n in numbers(text, names, allowed):
            if n not in allowed and not (n == int(n) and n <= extra_max):
                errors.append(f"{where}: con số {n:g} không có trong hồ sơ")
        errors.extend(text_errors(where, text))

    def check_item(where: str, kind: str, evidence: list[Evidence]) -> dict | None:
        if kind not in KIND_INFO:
            errors.append(f"{where}: kind '{kind}' không có trong danh sách")
            return None
        if kind in seen:
            errors.append(f"{where}: loại '{kind}' đã dùng ở mục trước")
        seen.add(kind)
        errors.extend(evidence_errors(where, evidence, facts))
        if kind not in found:
            kinds = ", ".join(sorted(found)) or "không loại nào (insights phải rỗng)"
            errors.append(
                f"{where}: signals không có tín hiệu cho loại '{kind}'; chỉ được dùng: {kinds}"
            )
            return None
        return found[kind]

    for i, ins in enumerate(result.insights, start=1):
        where = f"Nhận định {i}"
        sig = check_item(where, ins.kind, ins.evidence)
        if ins.severity not in SEVERITIES:
            errors.append(f"{where}: severity '{ins.severity}' không hợp lệ")
        if sig is not None:
            needed = [x["metric"] for x in sig["metrics"]]
            if not any(ev.metric in needed for ev in ins.evidence):
                errors.append(
                    f"{where}: evidence của loại '{ins.kind}' phải gồm một trong các chỉ số "
                    + ", ".join(f"'{m}'" for m in needed)
                )
        for name in ("summary", "cause", "impact"):
            check_text(f"{where} ({name})", getattr(ins, name), kind=ins.kind)
            errors += day_part_errors(f"{where} ({name})", getattr(ins, name), data)
        check_text(f"{where} (suggestion)", ins.suggestion, SUGGESTION_FREE_MAX, ins.kind)

    for i, item in enumerate(result.dismissed_signals, start=1):
        where = f"Mục bác {i}"
        sig = check_item(where, item.kind, item.evidence)
        check_text(f"{where} (reason)", item.reason, kind=item.kind)
        errors += day_part_errors(f"{where} (reason)", item.reason, data)
        if sig is None:
            continue
        if not sig["dismissible"]:
            errors.append(f"{where}: loại '{item.kind}' không được bác, phải đưa vào insights")
        elif not any(ev.metric in sig["dismiss_with"] for ev in item.evidence):
            # Chi tiết giảm nhẹ do code tìm ra và code giữ số: model nhỏ hay dẫn lại chỉ số của tín
            # hiệu thay vì chỉ số giảm nhẹ, bắt sửa mấy lượt cũng không đổi. Code tự thêm vào.
            metric = next((m for m in sig["dismiss_with"] if m in facts), None)
            if metric is None:
                errors.append(
                    f"{where}: muốn bác '{item.kind}' thì evidence phải gồm một trong các chỉ số "
                    + ", ".join(f"'{m}'" for m in sig["dismiss_with"])
                )
            else:
                item.evidence = [Evidence(metric=metric, value=facts[metric]), *item.evidence][:4]

    check_text("summary chung", result.summary)
    errors += day_part_errors("summary chung", result.summary, data)

    missing = [k for k in found if k not in seen]
    kept = [x.kind for x in result.insights]
    if missing and len(kept) < MAX_INSIGHTS:
        errors.append("Còn thiếu các loại có trong signals: " + ", ".join(missing))
    for k in missing:
        if found[k]["hard"] and len(kept) >= MAX_INSIGHTS:
            errors.append(f"Loại '{k}' là vấn đề nặng (hard), phải có trong insights")
    if errors:
        return None, errors

    # Model nhỏ hay chêm lời khuyên, hoặc chê dù không giữ vấn đề nào: code tự bỏ các câu đó
    result.summary = tidy_summary(result.summary, bool(result.insights))
    for ins in result.insights:
        ins.summary = drop_repeats(strip_advice(ins.summary))
        ins.cause = drop_repeats(hedge(ins.cause))
        ins.impact = drop_repeats(ins.impact)
        ins.suggestion = drop_repeats(ins.suggestion)
    out = result.model_dump()
    # Đã đủ 3 nhận định mà còn tín hiệu khác: để lần sau, không bắt AI bác điều vẫn đúng
    out["deferred"] = missing
    return out, []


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
                summary=ins["summary"],
                cause=ins["cause"],
                impact=ins["impact"],
                suggestion=ins["suggestion"],
                evidence={ev["metric"]: ev["value"] for ev in ins["evidence"]},
            )
        )


def fake_reply(messages: list[dict]) -> str:
    """AI giả (AI_PROVIDER=fake): giữ thẳng các tín hiệu, không cân nhắc."""
    data = json.loads(messages[1]["content"].split("\n", 1)[1])
    found = sorted(data["signals"], key=lambda s: not s["hard"])
    insights = [
        {
            "kind": s["kind"],
            "evidence": [{"metric": x["metric"], "value": x["value"]} for x in s["metrics"][:4]],
            "severity": "high" if s["hard"] else "medium",
            "summary": f"Tín hiệu: {KIND_INFO[s['kind']]}.",
            "cause": "Có thể có nhiều nguyên nhân (chế độ AI giả).",
            "impact": "Chế độ AI giả: chưa phân tích ảnh hưởng.",
            "suggestion": "Chế độ AI giả: chưa có gợi ý thật.",
        }
        for s in found[:MAX_INSIGHTS]
    ]
    summary = "Chế độ AI giả: nhận định lấy thẳng từ tín hiệu, chưa qua AI."
    return json.dumps(
        {"insights": insights, "dismissed_signals": [], "summary": summary}, ensure_ascii=False
    )
