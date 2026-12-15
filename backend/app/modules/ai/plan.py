"""Việc AI thứ ba (task "plan"): lộ trình học cá nhân hóa.

Chia việc giữa code và AI, cùng kiểu với hành vi và năng lực ("code là thư ký, AI là cố vấn"):
- Code gom dữ kiện: mục tiêu (ngày thi, phút mỗi ngày), danh mục bài và kỹ năng có thật kèm thời
  lượng, đồ thị tiên quyết, bài đã học, kết quả năng lực (mastery), nhận định hành vi (behavior),
  phản hồi "quá khó" trên lộ trình trước. Code lọc bài ứng viên (đủ tiên quyết), tính các trạng
  thái được phép cho từng bài, độ khó được phép cho từng kỹ năng, và các ràng buộc theo hành vi
  (đoán mò thì ôn trước, học dồn thì chia nhỏ…).
- AI chọn trạng thái từng bài (học tiếp, bỏ qua vì đã vững, ôn gấp, luyện thêm) theo thứ tự ưu
  tiên, lập việc hôm nay, nhận định có kịp mục tiêu không, giải thích từng bước.
- Code hậu kiểm: mã bài và kỹ năng phải có trong danh mục (khuôn JSON dùng enum), đúng tiên quyết,
  tổng phút vừa quỹ thời gian mỗi ngày, không lặp việc. Rồi code xếp tiếp 6 ngày còn lại của tuần
  theo thứ tự ưu tiên AI chọn.
- AI lỗi hoặc không gọi được: code tự lập lộ trình (fallback) để người học luôn có lộ trình.
"""

import json
import re
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import case, func, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import Attempt, LearnerGoal, LessonProgress, PracticeSession
from app.models.ai import AiRun, BehaviorInsight, LearningPlan, PlanItem, SkillAssessment
from app.models.content import Course, Lesson, LessonSkill, Skill, SkillPrerequisite, Unit
from app.modules.ai.checks import EMOJI_RE, SENTENCE_RE, allowed_numbers, numbers
from app.modules.ai.client import model_for
from app.modules.ai.mastery import reference_level
from app.modules.content.course_config import parse_course_config
from app.modules.plan.items import current_plan
from app.modules.profile.builder import MIN_SAMPLE
from app.modules.profile.fingerprint import data_fingerprint

PROMPT_VERSION = "plan-v1"

DEFAULT_DAILY_MINUTES = 30  # người học chưa đặt mục tiêu
WEEK_DAYS = 7
PRACTICE_MINUTES = 10  # một lượt luyện kỹ năng do code xếp
REVIEW_MAX_MINUTES = 15  # ôn lại bài: đọc lướt, không học lại cả bài
PRACTICE_MAX_MINUTES = 20
PRACTICE_MAX_MINUTES_SPLIT = 15  # học dồn: chia nhỏ
TODAY_MAX_ITEMS = 4
TODAY_MAX_ITEMS_LIGHT = 2  # đang bỏ dở hoặc nghỉ lâu: ít việc để quay lại
ON_TRACK_LOW, ON_TRACK_HIGH = 0.8, 1.2
# Số bài tối đa đưa AI xét (model nhỏ chạy CPU: câu trả lời ngắn); bài còn lại code gán trạng thái
MAX_AI_LESSONS = 8
MAX_AI_NEW_LESSONS = 3  # tỉ lệ cần/có nằm giữa hai mức thì AI được chọn

LEVEL_ORDER = ("not_started", "attempted", "familiar", "proficient", "mastered")
LEVEL_LABEL = {
    "not_started": "Chưa học",
    "attempted": "Mới làm",
    "familiar": "Làm quen",
    "proficient": "Khá",
    "mastered": "Thành thạo",
}
STATUSES = ("continue", "skip_mastered", "review_urgent", "extra_practice")
STATUS_INFO = {
    "continue": "học tiếp: bài chưa học, đủ kỹ năng nền",
    "skip_mastered": "bỏ qua vì đã vững: kỹ năng của bài đã Khá hoặc Thành thạo",
    "review_urgent": "ôn gấp: đã học nhưng kỹ năng còn yếu hoặc người học báo quá khó",
    "extra_practice": "luyện thêm: đã học, cần làm thêm câu để chắc hoặc để có dữ liệu",
}
STATUS_LABEL = {
    "continue": "Học tiếp",
    "skip_mastered": "Bỏ qua vì đã vững",
    "review_urgent": "Ôn gấp",
    "extra_practice": "Luyện thêm",
    "locked": "Chưa mở",
}
KINDS = ("new_lesson", "review", "practice")
KIND_LABEL = {"new_lesson": "Học bài mới", "review": "Ôn lại bài", "practice": "Luyện tập"}
ON_TRACK = ("yes", "no", "unknown")
# Nhận định hành vi (behavior) dẫn tới ràng buộc nào của lộ trình
REVIEW_FIRST_KINDS = {"guessing", "rushing"}
SPLIT_KINDS = {"cramming", "irregular"}
LIGHT_KINDS = {"abandoning", "inactive"}

SYSTEM_PROMPT = """Bạn là cố vấn lộ trình học, đang hỗ trợ người học <<SUBJECT>>.
Bạn nhận DỮ KIỆN dạng JSON do hệ thống tính sẵn; chỉ dùng số liệu có trong đó.

Nhiệm vụ:
1. "lessons": mỗi bài trong candidates đúng một mục, xếp theo thứ tự ưu tiên học (quan trọng
   trước). status chọn trong allowed của bài đó. reason 1 câu giải thích vì sao.
2. "today": việc hôm nay, tối đa rules.today_max_items việc, tổng minutes không quá
   goal.daily_minutes. kind:
   - new_lesson: học bài có status continue (target = mã bài, minutes = min của bài);
   - review: ôn lại bài đã học có status review_urgent (target = mã bài);
   - practice: luyện câu hỏi một kỹ năng (target = mã kỹ năng trong skills, difficulty chọn trong
     difficulties của kỹ năng, minutes bội của 5, không quá rules.practice_max_minutes).
   Không lặp việc, không đưa bài skip_mastered vào today. reason 1 câu cho mỗi việc.
3. "on_track": chọn trong reference.allowed: yes (kịp mục tiêu), no (không kịp), unknown (chưa
   có ngày thi).
4. "summary": 2-3 câu tóm tắt lộ trình tuần này cho người học.

Trạng thái bài:
<<STATUSES>>

Ý nghĩa dữ kiện: skills.<mã>: level (mức năng lực), answers (số câu đã làm), correct_rate
(tỉ lệ đúng), too_hard (người học báo quá khó). candidates: min (phút), done (đã học xong),
skills (mã kỹ năng), notes (ghi chú của hệ thống). behavior: nhận định về cách học.
rules: ràng buộc theo cách học, notes giải thích vì sao.

Quy tắc: viết tiếng Việt, gọi người học là "bạn", gọi bài bằng tên bài, kỹ năng bằng tên kỹ năng
(không chép mã, không chép tên trường). Mỗi câu dưới 35 từ, không emoji. Chỉ trả về JSON."""

FIX_PROMPT = """Kết quả trên chưa đạt vì:
{errors}
Hãy sửa đúng các lỗi này và trả lại TOÀN BỘ JSON."""


class LessonResult(BaseModel):
    lesson: str
    status: str
    reason: str = Field(min_length=1, max_length=400)


class TodayItem(BaseModel):
    kind: str
    target: str
    minutes: int
    difficulty: int | None = None
    reason: str = Field(min_length=1, max_length=400)


class Result(BaseModel):
    lessons: list[LessonResult]
    today: list[TodayItem]
    on_track: str
    summary: str = Field(min_length=1, max_length=600)


def schema(data: dict) -> dict:
    """Khuôn đầu ra: mã bài, mã kỹ năng, trạng thái chỉ được chọn trong danh mục có thật."""
    lesson_codes = [c["code"] for c in data["candidates"]] or ["none"]
    targets = lesson_codes + list(data["skills"])
    n = len(data["candidates"])
    return {
        "type": "object",
        "properties": {
            "lessons": {
                "type": "array",
                "minItems": n,
                "maxItems": n,
                "items": {
                    "type": "object",
                    "properties": {
                        "lesson": {"type": "string", "enum": lesson_codes},
                        "status": {"type": "string", "enum": list(STATUSES)},
                        "reason": {"type": "string", "maxLength": 400},
                    },
                    "required": ["lesson", "status", "reason"],
                },
            },
            "today": {
                "type": "array",
                "maxItems": data["rules"]["today_max_items"],
                "items": {
                    "type": "object",
                    "properties": {
                        "kind": {"type": "string", "enum": list(KINDS)},
                        "target": {"type": "string", "enum": targets},
                        "minutes": {"type": "integer"},
                        "difficulty": {"type": "integer", "enum": [1, 2, 3]},
                        "reason": {"type": "string", "maxLength": 400},
                    },
                    "required": ["kind", "target", "minutes", "reason"],
                },
            },
            "on_track": {"type": "string", "enum": list(ON_TRACK)},
            "summary": {"type": "string", "maxLength": 600},
        },
        "required": ["lessons", "today", "on_track", "summary"],
    }


# --- Đầu vào ---------------------------------------------------------------------------------


def _today(now: datetime) -> date:
    return now.astimezone(ZoneInfo(settings.APP_TIMEZONE)).date()


def _latest_done(db: Session, user_id: int, course_id: int, task: str) -> AiRun | None:
    return db.scalar(
        select(AiRun)
        .where(
            AiRun.user_id == user_id,
            AiRun.course_id == course_id,
            AiRun.task == task,
            AiRun.status.in_(("ok", "fixed")),
            AiRun.output["result"].astext.is_not(None),
        )
        .order_by(AiRun.id.desc())
        .limit(1)
    )


def plan_fingerprint(db: Session, user_id: int, course_id: int, now: datetime | None = None) -> str:
    """Không đổi nghĩa là lập lại cũng đọc đúng dữ liệu cũ (kể cả kết quả AI khác, phản hồi)."""
    model = "fake" if settings.AI_PROVIDER == "fake" else model_for("plan")
    mastery_run = _latest_done(db, user_id, course_id, "mastery")
    behavior_run = _latest_done(db, user_id, course_id, "behavior")
    plan = current_plan(db, user_id, course_id)
    feedback = None
    if plan is not None:
        feedback = db.execute(
            select(PlanItem.status, func.count())
            .where(PlanItem.plan_id == plan.id)
            .group_by(PlanItem.status)
            .order_by(PlanItem.status)
        ).all()
    return data_fingerprint(
        db,
        user_id,
        course_id,
        now,
        PROMPT_VERSION,
        model,
        mastery_run.id if mastery_run else None,
        behavior_run.id if behavior_run else None,
        feedback,
    )


def _skill_stats(db: Session, user_id: int, course_id: int, now: datetime) -> dict[int, tuple]:
    """(số câu hợp lệ, số câu đúng) theo kỹ năng, đã bỏ câu đoán mò."""
    rows = db.execute(
        select(
            Attempt.skill_id,
            func.count(Attempt.id),
            func.sum(case((Attempt.is_correct, 1), else_=0)),
        )
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(
            Attempt.user_id == user_id,
            PracticeSession.course_id == course_id,
            Attempt.is_rapid_guess.is_(False),
            Attempt.answered_at <= now,
        )
        .group_by(Attempt.skill_id)
    ).all()
    return {sid: (n, int(c or 0)) for sid, n, c in rows}


def difficulties(level: str, careful: bool) -> list[int]:
    """Độ khó được phép khi luyện một kỹ năng theo mức năng lực."""
    allowed = {
        "not_started": [1],
        "attempted": [1, 2],
        "familiar": [1, 2],
        "proficient": [2, 3],
        "mastered": [3],
    }[level]
    if careful:  # đoán mò, làm vội: không đẩy lên câu khó
        allowed = [d for d in allowed if d <= 2] or [2]
    return allowed


def lesson_allowed(
    done: bool, level: str, too_hard: bool, misconception: bool = False
) -> tuple[list[str], list[str]]:
    """Các trạng thái được phép cho một bài (đã đủ tiên quyết) và ghi chú vì sao."""
    notes: list[str] = []
    strong = level in ("proficient", "mastered")
    if not done:
        allowed = ["continue", "skip_mastered"] if strong else ["continue"]
        if strong:
            notes.append("chưa học bài nhưng làm câu hỏi đã tốt: có thể bỏ qua")
    else:
        allowed = {
            "not_started": ["extra_practice"],
            "attempted": ["review_urgent", "extra_practice"],
            "familiar": ["extra_practice", "review_urgent"],
            "proficient": ["extra_practice", "skip_mastered"],
            "mastered": ["skip_mastered", "extra_practice"],
        }[level]
        if level == "not_started":
            notes.append("đã học bài nhưng chưa làm câu nào: cần luyện để biết mức")
    if misconception and done:
        notes.append("hiểu sai khái niệm: nên ôn lại bài")
        if "review_urgent" not in allowed:
            allowed = [*allowed, "review_urgent"]
    if too_hard:
        notes.append("người học báo quá khó")
        if done and "review_urgent" not in allowed:
            allowed = ["review_urgent", *allowed]
    return allowed, notes


def build_input(db: Session, run: AiRun, now: datetime | None = None) -> dict | None:
    """Dữ kiện cho AI lập lộ trình; None nếu khóa chưa có bài và kỹ năng nào."""
    now = now or datetime.now(UTC)
    user_id, course_id = run.user_id, run.course_id
    fingerprint = plan_fingerprint(db, user_id, course_id, now)
    today = _today(now)
    course = db.get(Course, course_id)
    config = parse_course_config(course.config).ai
    skills = db.scalars(
        select(Skill).where(Skill.course_id == course_id).order_by(Skill.position, Skill.id)
    ).all()
    lessons = db.execute(
        select(Lesson, Unit)
        .join(Unit, Unit.id == Lesson.unit_id)
        .where(Unit.course_id == course_id, Lesson.status == "active")
        .order_by(Unit.position, Lesson.position)
    ).all()
    if not skills and not lessons:
        return None
    by_id = {s.id: s for s in skills}
    lesson_ids = [lesson.id for lesson, _ in lessons]
    lesson_skills: dict[int, list[int]] = {}
    for lid, sid in db.execute(
        select(LessonSkill.lesson_id, LessonSkill.skill_id).where(
            LessonSkill.lesson_id.in_(lesson_ids)
        )
    ).all():
        lesson_skills.setdefault(lid, []).append(sid)
    prereqs: dict[int, list[int]] = {}
    for sid, pid in db.execute(
        select(SkillPrerequisite.skill_id, SkillPrerequisite.prerequisite_id).where(
            SkillPrerequisite.skill_id.in_(list(by_id))
        )
    ).all():
        prereqs.setdefault(sid, []).append(pid)
    completed = set(
        db.scalars(
            select(LessonProgress.lesson_id).where(
                LessonProgress.user_id == user_id,
                LessonProgress.lesson_id.in_(lesson_ids),
                LessonProgress.completed_at.is_not(None),
            )
        ).all()
    )
    goal = db.scalar(
        select(LearnerGoal).where(
            LearnerGoal.user_id == user_id, LearnerGoal.course_id == course_id
        )
    )
    budget = goal.daily_minutes if goal else DEFAULT_DAILY_MINUTES
    days_left = (goal.exam_date - today).days if goal and goal.exam_date else None

    # Mức năng lực: kết quả AI mastery mới nhất; chưa có thì code tính từ tỉ lệ đúng
    stats = _skill_stats(db, user_id, course_id, now)
    mastery_run = _latest_done(db, user_id, course_id, "mastery")
    assessed: dict[int, SkillAssessment] = {}
    if mastery_run is not None:
        for a in db.scalars(
            select(SkillAssessment).where(SkillAssessment.run_id == mastery_run.id)
        ).all():
            assessed[a.skill_id] = a

    def level_of(sid: int) -> str:
        if sid in assessed:
            return assessed[sid].level
        n, c = stats.get(sid, (0, 0))
        if n >= MIN_SAMPLE:
            return reference_level(c / n, n)
        return "attempted" if n else "not_started"

    levels = {sid: level_of(sid) for sid in by_id}

    # Hành vi: nhận định mới nhất mà người học không bác bỏ
    behavior_kinds: list[str] = []
    behavior_run = _latest_done(db, user_id, course_id, "behavior")
    if behavior_run is not None:
        behavior_kinds = list(
            db.scalars(
                select(BehaviorInsight.kind)
                .where(
                    BehaviorInsight.run_id == behavior_run.id,
                    func.coalesce(BehaviorInsight.user_feedback, "") != "disagree",
                )
                .order_by(BehaviorInsight.id)
            ).all()
        )
    careful = bool(REVIEW_FIRST_KINDS & set(behavior_kinds))

    # Phản hồi trên lộ trình hiện tại: việc báo "quá khó" (skipped) và việc đã xong
    too_hard_lessons: set[int] = set()
    too_hard_skills: set[int] = set()
    done_items = 0
    plan = current_plan(db, user_id, course_id)
    if plan is not None:
        for item in db.scalars(select(PlanItem).where(PlanItem.plan_id == plan.id)).all():
            if item.status == "skipped":
                if item.lesson_id:
                    too_hard_lessons.add(item.lesson_id)
                    too_hard_skills.update(lesson_skills.get(item.lesson_id, []))
                if item.skill_id:
                    too_hard_skills.add(item.skill_id)
            elif item.status == "done":
                done_items += 1

    def lessons_of(sid: int) -> list[int]:
        return [lid for lid, sids in lesson_skills.items() if sid in sids]

    def satisfied(pid: int) -> bool:
        """Kỹ năng nền đủ khi đã Làm quen trở lên, hoặc đã học hết bài dạy nó (không có bài thì
        không chặn: dữ liệu khóa có thể chưa khai báo đủ)."""
        if pid not in by_id:
            return True
        if LEVEL_ORDER.index(levels[pid]) >= LEVEL_ORDER.index("familiar"):
            return True
        own = lessons_of(pid)
        return all(lid in completed for lid in own)

    errors = {sid: a.main_error for sid, a in assessed.items()}
    skills_out: dict[str, dict] = {}
    for s in skills:
        n, c = stats.get(s.id, (0, 0))
        info: dict = {
            "name": s.name,
            "level": levels[s.id],
            "answers": n,
            "correct_rate": round(c / n, 2) if n else None,
            "difficulties": difficulties(levels[s.id], careful or errors.get(s.id) == "guessing"),
        }
        if s.id in assessed and assessed[s.id].main_error != "none":
            info["main_error"] = assessed[s.id].main_error
        if s.id in too_hard_skills:
            info["too_hard"] = True
        skills_out[s.code] = info

    candidates, locked = [], []
    for lesson, unit in lessons:
        sids = lesson_skills.get(lesson.id, [])
        missing = sorted(
            {p for sid in sids for p in prereqs.get(sid, []) if p not in sids and not satisfied(p)}
        )
        done = lesson.id in completed
        level = min((levels[sid] for sid in sids), key=LEVEL_ORDER.index, default="not_started")
        base = {
            "code": lesson.code,
            "title": lesson.title,
            "unit": unit.title,
            "min": lesson.est_minutes,
            "skills": [by_id[sid].code for sid in sids],
            "done": done,
            "level": level,
        }
        if missing and not done:
            locked.append({**base, "needs": [by_id[p].code for p in missing]})
            continue
        misconception = any(errors.get(sid) == "misconception" for sid in sids)
        allowed, notes = lesson_allowed(done, level, lesson.id in too_hard_lessons, misconception)
        candidates.append({**base, "allowed": allowed, "notes": notes})

    # Bài đưa AI xét: bài cần ôn hoặc có ghi chú trước, rồi vài bài mới kế tiếp, rồi bài đã học
    # yếu nhất; bài còn lại code gán trạng thái đầu tiên được phép
    def rank(c: dict) -> tuple:
        if c["notes"] or c["allowed"][0] == "review_urgent":
            return (0, LEVEL_ORDER.index(c["level"]))
        if not c["done"]:
            return (1, 0)
        return (2, LEVEL_ORDER.index(c["level"]))

    ranked = sorted(range(len(candidates)), key=lambda i: (rank(candidates[i]), i))
    chosen, new = [], 0
    for i in ranked:
        is_new = rank(candidates[i])[0] == 1
        if len(chosen) < MAX_AI_LESSONS and (not is_new or new < MAX_AI_NEW_LESSONS):
            chosen.append(i)
            new += is_new
    auto = [c for i, c in enumerate(candidates) if i not in chosen]
    candidates = [c for i, c in enumerate(candidates) if i in chosen]

    # Ràng buộc theo hành vi
    rule_notes = []
    if careful:
        rule_notes.append("có dấu hiệu đoán mò hoặc làm vội: việc đầu tiên là ôn hoặc luyện")
    split = bool(SPLIT_KINDS & set(behavior_kinds))
    if split:
        rule_notes.append("có dấu hiệu học dồn hoặc thất thường: chia nhỏ lượt luyện")
    light = bool(LIGHT_KINDS & set(behavior_kinds))
    if light:
        rule_notes.append("có dấu hiệu bỏ dở hoặc nghỉ lâu: ít việc mỗi ngày để dễ quay lại")
    rules = {
        "today_max_items": TODAY_MAX_ITEMS_LIGHT if light else TODAY_MAX_ITEMS,
        "practice_max_minutes": PRACTICE_MAX_MINUTES_SPLIT if split else PRACTICE_MAX_MINUTES,
        "review_first": careful,
        "notes": rule_notes,
    }

    # Có kịp mục tiêu không: phút cần (bài chưa học + luyện kỹ năng chưa vững) so với phút có
    need = sum(
        c["min"] for c in candidates + auto if not c["done"] and c["allowed"][0] == "continue"
    )
    need += sum(lk["min"] for lk in locked)
    need += PRACTICE_MINUTES * sum(
        1 for s in skills_out.values() if s["level"] not in ("proficient", "mastered")
    )
    reference: dict = {"need_minutes": need}
    if days_left is None or days_left < 0:
        reference["allowed"] = ["unknown"]
    else:
        have = max(days_left, 0) * budget
        reference["have_minutes"] = have
        ratio = need / have if have else float("inf")
        reference["allowed"] = (
            ["yes"]
            if ratio <= ON_TRACK_LOW
            else ["no"]
            if ratio >= ON_TRACK_HIGH
            else ["yes", "no"]
        )

    return {
        "_fingerprint": fingerprint,
        "today": today.isoformat(),
        "course": {"code": course.code, "subject": config.subject or course.title},
        "goal": {
            "daily_minutes": budget,
            "days_left": days_left,
            "target_percent": goal.target_percent if goal else None,
            "set_by_learner": goal is not None,
        },
        "skills": skills_out,
        "candidates": candidates,
        "auto": auto,
        "locked": locked,
        "behavior": behavior_kinds,
        "rules": rules,
        "reference": reference,
        "done_items_last_plan": done_items,
    }


def messages(data: dict) -> list[dict]:
    statuses = "\n".join(f"- {k}: {v}" for k, v in STATUS_INFO.items())
    subject = (data.get("course") or {}).get("subject") or "khóa học này"
    system = SYSTEM_PROMPT.replace("<<SUBJECT>>", subject).replace("<<STATUSES>>", statuses)
    # Bài chưa mở do code ghi, chỉ đưa tên cho AI biết; bỏ các trường AI không cần đọc
    shown = {
        k: v
        for k, v in data.items()
        if not k.startswith("_") and k not in ("locked", "auto", "done_items_last_plan")
    }
    shown["candidates"] = [
        {k: v for k, v in c.items() if k not in ("unit",) and (v or k == "done")}
        for c in data["candidates"]
    ]
    later = [x["title"] for x in data["locked"] + data.get("auto", [])]
    if later:
        shown["later_titles"] = later[:10]
    text = json.dumps(shown, ensure_ascii=False, separators=(",", ":"))
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": f"DỮ KIỆN:\n{text}"},
    ]


def fix_message(errors: list[str]) -> str:
    return FIX_PROMPT.format(errors="\n".join(f"- {e}" for e in errors))


# --- Lịch tuần (code xếp) --------------------------------------------------------------------


def _skill_of(lesson: dict, data: dict) -> str | None:
    """Kỹ năng yếu nhất của bài, để luyện sau khi học hoặc ôn."""
    codes = [c for c in lesson["skills"] if c in data["skills"]]
    if not codes:
        return None
    return min(codes, key=lambda c: LEVEL_ORDER.index(data["skills"][c]["level"]))


def _practice(code: str, data: dict, minutes: int = PRACTICE_MINUTES) -> dict:
    s = data["skills"][code]
    minutes = min(minutes, data["rules"]["practice_max_minutes"])
    return {
        "kind": "practice",
        "target": code,
        "minutes": minutes,
        "difficulty": s["difficulties"][0],
        "reason": f"Luyện {s['name']} ở mức {LEVEL_LABEL[s['level']]}.",
    }


def action_queue(order: list[dict], data: dict) -> list[dict]:
    """Việc theo thứ tự ưu tiên: mỗi bài sinh việc theo trạng thái đã chọn."""
    by_code = {c["code"]: c for c in data["candidates"] + data.get("auto", [])}
    queue: list[dict] = []
    for x in order:
        c = by_code[x["lesson"]]
        skill = _skill_of(c, data)
        if x["status"] == "continue":
            queue.append(
                {
                    "kind": "new_lesson",
                    "target": c["code"],
                    "minutes": c["min"],
                    "difficulty": None,
                    "reason": f"Học bài mới: {c['title']}.",
                }
            )
            if skill:
                queue.append(_practice(skill, data))
        elif x["status"] == "review_urgent":
            queue.append(
                {
                    "kind": "review",
                    "target": c["code"],
                    "minutes": min(c["min"], REVIEW_MAX_MINUTES),
                    "difficulty": None,
                    "reason": f"Ôn lại {c['title']} vì kỹ năng còn yếu.",
                }
            )
            if skill:
                queue.append(_practice(skill, data))
        elif x["status"] == "extra_practice" and skill:
            queue.append(_practice(skill, data))
    # Kỹ năng không có bài nào dạy (dữ liệu khóa chưa đủ) vẫn luyện được bằng câu hỏi
    taught = {s for c in data["candidates"] + data.get("auto", []) for s in c["skills"]}
    taught |= {s for c in data["locked"] for s in c["skills"]}
    for code, s in data["skills"].items():
        if code not in taught and s["level"] not in ("mastered",) and s["answers"]:
            queue.append(_practice(code, data))
    return queue


def _key(item: dict) -> tuple[str, str]:
    return item["kind"], item["target"]


def fit_day(queue: list[dict], budget: int, max_items: int) -> list[dict]:
    """Lấy việc từ đầu hàng chờ cho vừa quỹ phút của một ngày (luôn lấy ít nhất một việc).

    Giữ đúng thứ tự: gặp việc không vừa thì dừng, để không luyện kỹ năng trước khi học bài."""
    day: list[dict] = []
    used = 0
    rest = []
    for i, item in enumerate(queue):
        if _key(item) in {_key(x) for x in day}:
            rest.append(item)
            continue
        if len(day) >= max_items or (day and used + item["minutes"] > budget):
            rest.extend(queue[i:])
            break
        day.append(item)
        used += item["minutes"]
    queue[:] = rest
    return day


def unlocked_later(scheduled: list[dict], data: dict) -> list[dict]:
    """Bài chưa mở mà các bài nền đã được xếp trong tuần: xếp tiếp sau bài nền (người học làm
    theo lộ trình thì tới lúc đó đã đủ kỹ năng nền)."""
    lessons = {c["code"]: c for c in data["candidates"] + data.get("auto", [])}
    strong = ("familiar", "proficient", "mastered")
    covered = {code for code, s in data["skills"].items() if s["level"] in strong}
    covered |= {s for c in lessons.values() if c["done"] for s in c["skills"]}
    for x in scheduled:
        if x["kind"] == "new_lesson" and x["target"] in lessons:
            covered |= set(lessons[x["target"]]["skills"])
    out: list[dict] = []
    pending = list(data["locked"])
    changed = True
    while changed:
        changed = False
        for c in list(pending):
            if set(c["needs"]) <= covered:
                pending.remove(c)
                covered |= set(c["skills"])
                changed = True
                out.append(
                    {
                        "kind": "new_lesson",
                        "target": c["code"],
                        "minutes": c["min"],
                        "difficulty": None,
                        "reason": f"Học bài mới: {c['title']}, sau khi xong bài nền.",
                    }
                )
                skill = _skill_of(c, data)
                if skill:
                    out.append(_practice(skill, data))
    return out


def week_days(today_items: list[dict], order: list[dict], data: dict) -> list[list[dict]]:
    """Ngày 0 là việc hôm nay (AI chọn); 6 ngày sau code xếp theo thứ tự ưu tiên, hết việc thì
    luyện lại các kỹ năng chưa vững (ôn giãn cách)."""
    budget = data["goal"]["daily_minutes"]
    max_items = data["rules"]["today_max_items"]
    planned = {_key(x) for x in today_items}
    queue = [x for x in action_queue(order, data) if _key(x) not in planned]
    queue += unlocked_later(today_items + queue, data)
    weak = sorted(
        (c for c, s in data["skills"].items() if s["level"] != "mastered" and s["answers"]),
        key=lambda c: LEVEL_ORDER.index(data["skills"][c]["level"]),
    )
    days = [today_items]
    for _ in range(1, WEEK_DAYS):
        if not queue and weak:
            queue = [_practice(c, data) for c in weak]
            weak = weak[1:] + weak[:1]  # đổi thứ tự mỗi lượt cho bớt đơn điệu
        days.append(fit_day(queue, budget, max_items) if queue else [])
    return days


# --- Lộ trình do code lập (AI giả và dự phòng khi AI lỗi) -----------------------------------

FALLBACK_PRIORITY = {"review_urgent": 0, "continue": 1, "extra_practice": 2, "skip_mastered": 3}


def code_reason(c: dict, status: str, data: dict) -> str:
    names = ", ".join(data["skills"][s]["name"] for s in c["skills"] if s in data["skills"])
    level = LEVEL_LABEL[c["level"]]
    if status == "continue":
        return "Bài tiếp theo trong chương trình, các kỹ năng nền đã đủ."
    if status == "skip_mastered":
        return f"Kỹ năng {names} đã ở mức {level}, có thể bỏ qua bài này."
    if status == "review_urgent":
        if "người học báo quá khó" in c["notes"]:
            return "Bạn báo bài này quá khó nên cần ôn lại trước khi học tiếp."
        return f"Kỹ năng {names} mới ở mức {level}, cần ôn lại bài."
    return f"Đã học bài, kỹ năng {names} đang ở mức {level}, cần luyện thêm cho chắc."


def code_plan(data: dict) -> dict:
    """Lộ trình theo đúng quy tắc của code, cùng dạng với kết quả AI."""
    lessons = sorted(
        (
            {
                "lesson": c["code"],
                "status": c["allowed"][0],
                "reason": code_reason(c, c["allowed"][0], data),
            }
            for c in data["candidates"]
        ),
        key=lambda x: FALLBACK_PRIORITY[x["status"]],
    )
    queue = action_queue(lessons, data)
    if data["rules"]["review_first"]:
        queue.sort(key=lambda x: x["kind"] == "new_lesson")
    today = fit_day(queue, data["goal"]["daily_minutes"], data["rules"]["today_max_items"])
    on_track = data["reference"]["allowed"][0]
    summary = {
        "yes": "Với số phút mỗi ngày hiện tại, bạn đủ thời gian học hết các bài còn lại.",
        "no": "Số phút mỗi ngày hiện tại chưa đủ để học hết các bài còn lại trước kỳ thi.",
        "unknown": "Bạn chưa đặt ngày thi nên hệ thống xếp việc theo thứ tự ưu tiên.",
    }[on_track]
    return {
        "lessons": lessons,
        "today": [{k: v for k, v in x.items() if v is not None} for x in today],
        "on_track": on_track,
        "summary": summary + " Lộ trình ưu tiên bài cần ôn, rồi tới bài mới.",
    }


def fake_reply(messages: list[dict]) -> str:
    """AI giả (AI_PROVIDER=fake): trả lộ trình do code lập."""
    data = json.loads(messages[1]["content"].split("\n", 1)[1])
    data.setdefault("locked", [])
    for c in data["candidates"]:
        c.setdefault("notes", [])
        c.setdefault("done", False)
    return json.dumps(code_plan(data), ensure_ascii=False)


# --- Hậu kiểm --------------------------------------------------------------------------------

IDENT_RE = re.compile(r"\b[a-z]+(?:_[a-z0-9]+)+\b")


def _clean_text(text: str, data: dict, allowed: set[float], names: list[str]) -> str:
    """Đổi mã bài, mã kỹ năng sang tên; bỏ câu có số bịa, câu còn tên trường, emoji."""
    words = {
        c["code"]: c["title"] for c in data["candidates"] + data["locked"] + data.get("auto", [])
    }
    words |= {code: s["name"] for code, s in data["skills"].items()}
    for code in sorted(words, key=len, reverse=True):
        text = re.sub(rf"['\"“”]?\b{re.escape(code)}\b['\"“”]?", words[code], text)
    text = EMOJI_RE.sub("", text)
    kept = []
    for sentence in SENTENCE_RE.split(text.strip()):
        if not sentence:
            continue
        if any(n not in allowed for n in numbers(sentence, names, allowed)):
            continue
        if IDENT_RE.search(sentence):
            continue
        kept.append(sentence)
    return " ".join(kept).strip()


def check(raw: str, data: dict) -> tuple[dict | None, list[str]]:
    """Kiểm kết quả của AI. Lỗi về lựa chọn (trạng thái, bài chưa mở, kịp mục tiêu) trả lại cho
    AI sửa; lỗi cơ học (số phút, độ khó, lặp việc, vượt quỹ thời gian) code tự chỉnh và ghi vào
    "adjusted"."""
    try:
        result = Result.model_validate_json(raw)
    except ValidationError as e:
        return None, [
            f"Sai mẫu JSON ở {'.'.join(map(str, x['loc'])) or 'gốc'}: {x['msg']}"
            for x in e.errors()[:5]
        ]
    errors: list[str] = []
    adjusted: list[str] = []
    by_code = {c["code"]: c for c in data["candidates"]}
    locked = {c["code"]: c for c in data["locked"]}
    skills = data["skills"]
    rules = data["rules"]
    budget = data["goal"]["daily_minutes"]
    names = [data["course"].get("subject", "")]
    names += [c["title"] for c in data["candidates"] + data["locked"] + data.get("auto", [])]
    names += [s["name"] for s in skills.values()]
    allowed = allowed_numbers({k: v for k, v in data.items() if not k.startswith("_")})
    allowed |= {float(c["min"]) for c in data["candidates"]}
    allowed |= set(range(5, 241, 5))  # số phút của việc

    # Trạng thái từng bài: mỗi bài một mục (giữ mục cuối), đúng lựa chọn được phép
    latest: dict[str, LessonResult] = {}
    for x in result.lessons:
        if x.lesson in by_code:
            latest[x.lesson] = x
        elif x.lesson in locked:
            errors.append(f"Bài '{x.lesson}' chưa mở (thiếu kỹ năng nền), không xếp vào lessons")
        else:
            errors.append(f"Bài '{x.lesson}' không có trong candidates")
    missing = [code for code in by_code if code not in latest]
    if missing:
        errors.append("Còn thiếu trạng thái cho bài: " + ", ".join(missing))
    for code, x in latest.items():
        if x.status not in by_code[code]["allowed"]:
            errors.append(
                f"Bài '{code}': status '{x.status}' không được phép; chọn một trong "
                + ", ".join(by_code[code]["allowed"])
            )
    status = {code: x.status for code, x in latest.items()}

    # Việc hôm nay
    today: list[dict] = []
    seen: set[tuple[str, str]] = set()
    for i, item in enumerate(result.today, start=1):
        where = f"Việc {i} hôm nay"
        key = (item.kind, item.target)
        if key in seen:
            adjusted.append(f"{where}: bỏ việc lặp {item.kind} {item.target}")
            continue
        if item.kind not in KINDS:
            errors.append(f"{where}: kind '{item.kind}' không hợp lệ")
            continue
        out = {"kind": item.kind, "target": item.target, "minutes": item.minutes}
        if item.kind in ("new_lesson", "review"):
            if item.target in locked:
                errors.append(f"{where}: bài '{item.target}' chưa mở, chưa đủ kỹ năng nền")
                continue
            if item.target not in by_code:
                errors.append(f"{where}: target của {item.kind} phải là mã bài trong candidates")
                continue
            c = by_code[item.target]
            st = status.get(item.target)
            if st == "skip_mastered":
                errors.append(f"{where}: bài '{item.target}' đã chọn bỏ qua, không đưa vào today")
                continue
            if item.kind == "new_lesson" and c["done"]:
                adjusted.append(f"{where}: bài đã học, đổi new_lesson thành review")
                out["kind"] = "review"
            if item.kind == "review" and not c["done"]:
                adjusted.append(f"{where}: bài chưa học, đổi review thành new_lesson")
                out["kind"] = "new_lesson"
            cap = c["min"] if out["kind"] == "new_lesson" else min(c["min"], REVIEW_MAX_MINUTES)
            if out["kind"] == "new_lesson" and item.minutes != cap:
                adjusted.append(f"{where}: số phút học bài lấy theo bài ({cap})")
                out["minutes"] = cap
            elif out["kind"] == "review" and not 5 <= item.minutes <= cap:
                adjusted.append(f"{where}: số phút ôn đặt lại thành {cap}")
                out["minutes"] = cap
        else:
            if item.target not in skills:
                errors.append(f"{where}: target của practice phải là mã kỹ năng trong skills")
                continue
            s = skills[item.target]
            minutes = max(5, min(rules["practice_max_minutes"], round(item.minutes / 5) * 5))
            if minutes != item.minutes:
                adjusted.append(f"{where}: số phút luyện đặt lại thành {minutes}")
            out["minutes"] = minutes
            diff = item.difficulty
            if diff not in s["difficulties"]:
                adjusted.append(
                    f"{where}: độ khó {diff} không hợp mức {s['level']}, "
                    f"đổi thành {s['difficulties'][0]}"
                )
                diff = s["difficulties"][0]
            out["difficulty"] = diff
        seen.add((out["kind"], out["target"]))
        reason = _clean_text(item.reason, data, allowed, names)
        out["reason"] = reason or f"{KIND_LABEL[out['kind']]}."
        today.append(out)

    order_codes = [{"lesson": c, "status": st} for c, st in status.items()]
    if not today and not errors and action_queue(order_codes, data):
        errors.append("today đang trống: hãy chọn ít nhất một việc cho hôm nay")
    if result.on_track not in data["reference"]["allowed"]:
        errors.append(
            f"on_track '{result.on_track}' không hợp với số liệu; chọn một trong "
            + ", ".join(data["reference"]["allowed"])
        )
    if errors:
        return None, errors

    # Ràng buộc theo hành vi và quỹ thời gian: code tự chỉnh
    if rules["review_first"] and today and today[0]["kind"] == "new_lesson":
        first = next((x for x in today if x["kind"] != "new_lesson"), None)
        if first is not None:
            today.remove(first)
            today.insert(0, first)
            adjusted.append("Đoán mò hoặc làm vội: đưa việc ôn/luyện lên đầu")
    if len(today) > rules["today_max_items"]:
        adjusted.append(f"Bớt việc hôm nay còn {rules['today_max_items']}")
        today = today[: rules["today_max_items"]]
    kept, used = [], 0
    for x in today:
        if kept and used + x["minutes"] > budget:
            adjusted.append(f"Bỏ việc {x['kind']} {x['target']}: vượt {budget} phút mỗi ngày")
            continue
        kept.append(x)
        used += x["minutes"]
    today = kept

    order = [
        {
            "lesson": code,
            "status": x.status,
            "reason": _clean_text(x.reason, data, allowed, names)
            or code_reason(by_code[code], x.status, data),
        }
        for code, x in latest.items()
    ]
    order += [
        {
            "lesson": c["code"],
            "status": c["allowed"][0],
            "reason": code_reason(c, c["allowed"][0], data),
        }
        for c in data.get("auto", [])
    ]
    summary = _clean_text(result.summary, data, allowed, names) or code_plan(data)["summary"]
    days = week_days(today, order, data)
    week = {x["target"] for day in days for x in day if x["kind"] == "new_lesson"}
    for c in data["locked"]:
        need = ", ".join(skills[s]["name"] for s in c["needs"] if s in skills)
        reason = f"Cần vững {need} trước."
        if c["code"] in week:
            reason += " Đã xếp vào cuối tuần, sau các bài nền."
        order.append({"lesson": c["code"], "status": "locked", "reason": reason})
    return {
        "lessons": order,
        "days": [[{**x, "difficulty": x.get("difficulty")} for x in day] for day in days],
        "on_track": result.on_track,
        "summary": summary,
        "reference": data["reference"],
        "adjusted": adjusted,
    }, []


def fallback(data: dict) -> dict:
    """AI lỗi: code tự lập lộ trình, qua đúng phần hậu kiểm như kết quả AI."""
    result, errors = check(json.dumps(code_plan(data), ensure_ascii=False), data)
    assert not errors, errors
    return result | {"fallback": True}


# --- Lưu -------------------------------------------------------------------------------------


def save(db: Session, run: AiRun, result: dict) -> None:
    today = date.fromisoformat(run.input["today"]) if run.input else _today(datetime.now(UTC))
    lesson_ids = dict(
        db.execute(
            select(Lesson.code, Lesson.id)
            .join(Unit, Unit.id == Lesson.unit_id)
            .where(Unit.course_id == run.course_id)
        ).all()
    )
    skill_ids = dict(
        db.execute(select(Skill.code, Skill.id).where(Skill.course_id == run.course_id)).all()
    )
    version = (
        db.scalar(
            select(func.max(LearningPlan.version)).where(
                LearningPlan.user_id == run.user_id, LearningPlan.course_id == run.course_id
            )
        )
        or 0
    ) + 1
    db.execute(
        update(LearningPlan)
        .where(
            LearningPlan.user_id == run.user_id,
            LearningPlan.course_id == run.course_id,
            LearningPlan.is_current.is_(True),
        )
        .values(is_current=False)
    )
    plan = LearningPlan(
        run_id=run.id,
        user_id=run.user_id,
        course_id=run.course_id,
        version=version,
        is_current=True,
        on_track={"yes": True, "no": False}.get(result["on_track"]),
        summary=result["summary"],
        lesson_states=[{**x, "lesson_id": lesson_ids.get(x["lesson"])} for x in result["lessons"]],
    )
    db.add(plan)
    db.flush()
    for offset, day in enumerate(result["days"]):
        for pos, x in enumerate(day, start=1):
            is_skill = x["kind"] == "practice"
            db.add(
                PlanItem(
                    plan_id=plan.id,
                    day=today + timedelta(days=offset),
                    position=pos,
                    kind=x["kind"],
                    lesson_id=None if is_skill else lesson_ids.get(x["target"]),
                    skill_id=skill_ids.get(x["target"]) if is_skill else None,
                    difficulty=x.get("difficulty"),
                    minutes=x["minutes"],
                    reason=x["reason"],
                )
            )
