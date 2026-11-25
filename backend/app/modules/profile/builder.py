"""Dựng hồ sơ người học: gom dữ liệu thô thành một bản gọn, số liệu đã tính sẵn, để AI đọc.

Nguyên tắc (theo tài liệu định hướng):
- AI không tự tính: mọi con số ở đây là số đã tính và kiểm bằng code.
- Câu đoán mò (trả lời quá nhanh) bị loại khỏi tỉ lệ đúng; câu bỏ qua tính là sai.
- Mỗi tỉ lệ đi kèm cỡ mẫu và nhãn `sample` để AI biết khi nào chưa đủ dữ liệu để kết luận.
- Đáp án sai hay chọn đi kèm lý do sai của phương án đó, để AI phân loại lỗi mà không phải đoán.

Hồ sơ là dict thuần (đưa thẳng vào prompt dạng JSON). Đổi cấu trúc thì tăng PROFILE_VERSION.
"""

from collections import Counter, defaultdict
from datetime import UTC, date, datetime, time, timedelta
from statistics import median
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import (
    Attempt,
    LearnerGoal,
    LearningEvent,
    LessonProgress,
    PracticeSession,
)
from app.models.content import (
    Course,
    Lesson,
    LessonSkill,
    Question,
    QuestionOption,
    Skill,
    SkillPrerequisite,
    Unit,
)
from app.models.user import Enrollment, User
from app.modules.practice.service import close_stale_sessions

PROFILE_VERSION = 3
MIN_SAMPLE = 5  # dưới mức này tỉ lệ đúng chỉ để tham khảo
RECENT_N = 5  # số câu gần nhất để xem xu hướng
TOP_WRONG = 3  # số đáp án sai hay chọn nhất mỗi kỹ năng
RECENT_SESSIONS = 5
BEHAVIOR_WINDOW_DAYS = 30
# Hành vi chỉ xét lúc học và luyện; bài kiểm tra, thi thử là bối cảnh khác (áp lực thời gian)
BEHAVIOR_MODES = ("lesson_exercise", "practice")
WHY_WRONG_MAX = 200
# Hai sự kiện video cách nhau không quá mức này (khi đang phát) thì tính là thời gian xem
VIDEO_GAP_SEC = 60
DAY_PARTS = (("sang", 5, 12), ("chieu", 12, 18), ("toi", 18, 23))
# Nghỉ từ chừng này ngày thì coi là nghỉ học lâu; vừa quay lại thì ghi nhận trong vài ngày
GAP_DAYS = 5
RETURN_KEEP_DAYS = 3
# Bài mở ra mà không đụng tới chừng này ngày thì coi là đã rời bài (không phải đang xem dở)
LEFT_LESSON_DAYS = 2
# Nửa đầu so với nửa cuối phiên: phiên phải đủ dài, gộp đủ nhiều phiên mới kết luận được
LATE_MIN_SESSION = 4
LATE_MIN_SESSIONS = 3
LATE_MIN_ANSWERS = 12
# So tuần này với tuần trước: cỡ mẫu tối thiểu mỗi tuần và mức chênh đáng nói
CHANGE_MIN_ANSWERS = 10
CHANGE_MIN_SESSIONS = 5
MAX_CHANGES = 4


def _rate(part: int | float, whole: int | float) -> float | None:
    return round(part / whole, 2) if whole else None


def _sample(n: int) -> str:
    if n == 0:
        return "none"
    return "low" if n < MIN_SAMPLE else "ok"


def _day_part(hour: int) -> str:
    for name, start, end in DAY_PARTS:
        if start <= hour < end:
            return name
    return "khuya"


def _video_seconds_by_day(
    events: list[LearningEvent], since: datetime, tz: ZoneInfo
) -> dict[date, float]:
    """Thời gian xem video (giây) theo từng ngày địa phương trong cửa sổ từ `since`."""
    by_day: dict[date, float] = defaultdict(float)
    by_lesson: dict[int, list[LearningEvent]] = defaultdict(list)
    for e in events:
        if e.lesson_id is not None and e.created_at >= since:
            by_lesson[e.lesson_id].append(e)
    for evs in by_lesson.values():
        for prev, cur in zip(evs, evs[1:], strict=False):
            gap = (cur.created_at - prev.created_at).total_seconds()
            if prev.type == "play" and cur.type in ("play", "pause", "ended", "seek"):
                if 0 < gap <= VIDEO_GAP_SEC:
                    by_day[cur.created_at.astimezone(tz).date()] += gap
    return by_day


def _median_sec(attempts: list[Attempt]) -> float | None:
    return round(median(a.time_spent_ms for a in attempts) / 1000, 1) if attempts else None


def _answer_stats(attempts: list[Attempt]) -> dict:
    """Số liệu cách trả lời của một nhóm lượt làm (cùng cách tính với `behavior`)."""
    answered = [a for a in attempts if a.selected_option_id is not None]
    valid = [a for a in attempts if not a.is_rapid_guess]
    return {
        "answers": len(attempts),
        "rapid_guesses": sum(a.is_rapid_guess for a in answered),
        "rapid_guess_rate": _rate(sum(a.is_rapid_guess for a in answered), len(answered)),
        "correct_rate": _rate(sum(a.is_correct for a in valid), len(valid)),
        "median_answer_sec": _median_sec([a for a in valid if a.selected_option_id is not None]),
        "hint_rate": _rate(sum(a.used_hint for a in valid), len(valid)),
        "answer_change_rate": _rate(sum(a.answer_changes > 0 for a in valid), len(valid)),
        "skipped": sum(a.selected_option_id is None for a in attempts),
    }


def _late_session(
    sessions: list[PracticeSession],
    attempts: list[Attempt],
    difficulty: dict[int, int],
) -> dict | None:
    """Nửa đầu so với nửa cuối phiên, gộp các phiên đã nộp; None nếu chưa đủ dữ liệu.

    Phiên bỏ dở thiếu nửa cuối nên không tính. Phiên lẻ câu thì bỏ câu giữa. Kèm độ khó trung bình
    vì phiên luyện thường xếp câu dễ trước.
    """
    by_session: dict[int, list[Attempt]] = defaultdict(list)
    for a in attempts:
        by_session[a.session_id].append(a)
    first: list[Attempt] = []
    second: list[Attempt] = []
    counted = 0
    for s in sessions:
        rows = by_session.get(s.id, [])
        if s.end_reason != "submitted" or len(rows) < LATE_MIN_SESSION:
            continue
        half = len(rows) // 2
        first += rows[:half]
        second += rows[-half:]
        counted += 1
    if counted < LATE_MIN_SESSIONS or len(first) < LATE_MIN_ANSWERS:
        return None
    out: dict = {"sessions_counted": counted, "answers_per_half": len(first)}
    for name, rows in (("first_half", first), ("second_half", second)):
        stats = _answer_stats(rows)
        out[f"{name}_rapid_rate"] = stats["rapid_guess_rate"]
        out[f"{name}_correct_rate"] = stats["correct_rate"]
        out[f"{name}_median_sec"] = stats["median_answer_sec"]
        out[f"{name}_difficulty"] = round(
            sum(difficulty[a.question_id] for a in rows) / len(rows), 2
        )
    return out


def _returned_after_gap(active_dates: set[date], today: date) -> int | None:
    """Số ngày của đợt nghỉ dài ngay trước đợt học hiện tại, nếu vừa quay lại vài ngày."""
    days = sorted(active_dates, reverse=True)
    for cur, prev in zip(days, days[1:], strict=False):
        if (today - cur).days > RETURN_KEEP_DAYS:
            return None
        if (cur - prev).days >= GAP_DAYS:
            return (cur - prev).days
    return None


# Chỉ số so tuần: (tên, nhóm cỡ mẫu, mức chênh tối thiểu, giảm là tốt / tăng là tốt / không rõ)
CHANGE_RULES: tuple[tuple[str, str, float, str | None], ...] = (
    ("rapid_guess_rate", "answers", 0.1, "down"),
    ("abandon_rate", "sessions", 0.15, "down"),
    ("focus_lost_per_session", "sessions", 0.3, "down"),
    ("correct_rate", "answers", 0.1, "up"),
    ("skip_rate", "answers", 0.1, "down"),
    ("hint_rate", "answers", 0.15, None),
    ("answer_change_rate", "answers", 0.15, None),
)


def _week_stats(
    sessions: list[PracticeSession],
    attempts: list[Attempt],
    events: list[LearningEvent],
    start: datetime,
    end: datetime,
    now: datetime,
) -> dict:
    rows = [a for a in attempts if start <= a.answered_at < end]
    opened = [s for s in sessions if start <= s.started_at < end]
    closed = [s for s in opened if s.finished_at is not None and s.finished_at <= now]
    lost = sum(
        e.type == "focus_lost" and e.session_id is not None and start <= e.created_at < end
        for e in events
    )
    stats = _answer_stats(rows)
    return {
        **stats,
        "skip_rate": _rate(stats["skipped"], len(rows)),
        "abandon_rate": _rate(
            sum(s.end_reason in ("abandoned", "timeout") for s in closed), len(closed)
        ),
        "focus_lost_per_session": _rate(lost, len(opened)),
        "n_answers": len(rows),
        "n_sessions": len(closed),
    }


def _week_compare(prev: dict, cur: dict) -> list[dict]:
    """Chỉ số đổi rõ giữa 7 ngày trước đó và 7 ngày này; do code tính, AI không phải tự so."""
    minimum = {"answers": CHANGE_MIN_ANSWERS, "sessions": CHANGE_MIN_SESSIONS}
    out = []
    for name, unit, delta, good in CHANGE_RULES:
        a, b = prev[name], cur[name]
        n_prev, n_now = prev[f"n_{unit}"], cur[f"n_{unit}"]
        if a is None or b is None or min(n_prev, n_now) < minimum[unit]:
            continue
        if abs(b - a) < delta - 1e-9:
            continue
        trend = "up" if b > a else "down"
        out.append(
            {
                "metric": name,
                "prev": a,
                "now": b,
                "sample_unit": unit,
                "n_prev": n_prev,
                "n_now": n_now,
                "trend": trend,
                "better": None if good is None else trend == good,
            }
        )
    return out[:MAX_CHANGES]


def build_profile(db: Session, user_id: int, course_id: int, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    tz = ZoneInfo(settings.APP_TIMEZONE)
    today = now.astimezone(tz).date()

    def local_date(t: datetime) -> date:
        return t.astimezone(tz).date()

    # Phiên bỏ quên quá lâu được đóng (timeout) trước khi thống kê
    if close_stale_sessions(db, user_id, now):
        db.commit()

    course = db.get(Course, course_id)
    user = db.get(User, user_id)
    enrollment = db.scalar(
        select(Enrollment).where(Enrollment.user_id == user_id, Enrollment.course_id == course_id)
    )
    goal = db.scalar(
        select(LearnerGoal).where(
            LearnerGoal.user_id == user_id, LearnerGoal.course_id == course_id
        )
    )

    # --- Nội dung khóa --------------------------------------------------------------------
    skills = db.scalars(
        select(Skill).where(Skill.course_id == course_id).order_by(Skill.position)
    ).all()
    skill_code = {s.id: s.code for s in skills}
    prereqs: dict[int, list[str]] = defaultdict(list)
    for sid, pid in db.execute(
        select(SkillPrerequisite.skill_id, SkillPrerequisite.prerequisite_id).where(
            SkillPrerequisite.skill_id.in_(list(skill_code))
        )
    ).all():
        prereqs[sid].append(skill_code[pid])
    lessons = db.execute(
        select(Lesson, Unit)
        .join(Unit, Unit.id == Lesson.unit_id)
        .where(Unit.course_id == course_id, Lesson.status == "active")
        .order_by(Unit.position, Lesson.position)
    ).all()
    lesson_skills: dict[int, list[str]] = defaultdict(list)
    for lid, sid in db.execute(
        select(LessonSkill.lesson_id, LessonSkill.skill_id).where(
            LessonSkill.lesson_id.in_([lesson.id for lesson, _ in lessons])
        )
    ).all():
        lesson_skills[lid].append(skill_code[sid])

    # --- Dữ liệu học ----------------------------------------------------------------------
    sessions = db.scalars(
        select(PracticeSession)
        .where(
            PracticeSession.user_id == user_id,
            PracticeSession.course_id == course_id,
            PracticeSession.started_at <= now,
        )
        .order_by(PracticeSession.started_at)
    ).all()
    attempts = db.scalars(
        select(Attempt)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(
            Attempt.user_id == user_id,
            PracticeSession.course_id == course_id,
            Attempt.answered_at <= now,
        )
        .order_by(Attempt.answered_at, Attempt.id)
    ).all()
    questions = {
        q.id: q
        for q in db.scalars(
            select(Question).where(Question.id.in_({a.question_id for a in attempts}))
        ).all()
    }
    options = {
        o.id: o
        for o in db.scalars(
            select(QuestionOption).where(
                QuestionOption.id.in_({a.selected_option_id for a in attempts} - {None})
            )
        ).all()
    }
    events = db.scalars(
        select(LearningEvent)
        .where(
            LearningEvent.user_id == user_id,
            LearningEvent.course_id == course_id,
            LearningEvent.created_at <= now,
        )
        .order_by(LearningEvent.created_at, LearningEvent.id)
    ).all()
    progress = {
        p.lesson_id: p
        for p in db.scalars(
            select(LessonProgress).where(
                LessonProgress.user_id == user_id,
                LessonProgress.lesson_id.in_([lesson.id for lesson, _ in lessons]),
            )
        ).all()
    }

    valid = [a for a in attempts if not a.is_rapid_guess]

    # --- Mục tiêu -------------------------------------------------------------------------
    goal_out = None
    if goal is not None:
        goal_out = {
            "target_percent": goal.target_percent,
            "exam_date": goal.exam_date.isoformat() if goal.exam_date else None,
            "days_left": (goal.exam_date - today).days if goal.exam_date else None,
            "daily_minutes": goal.daily_minutes,
        }

    # --- Mức độ học -----------------------------------------------------------------------
    stamps = [a.answered_at for a in attempts] + [e.created_at for e in events]
    active_dates = {local_date(t) for t in stamps}
    # 7 ngày lịch (giờ địa phương), cùng cửa sổ với active_days_7d
    week_ago = datetime.combine(today - timedelta(days=6), time.min, tzinfo=tz)
    cap = settings.ATTEMPT_TIME_CAP_MS
    daily_sec_7d: dict[date, float] = _video_seconds_by_day(list(events), week_ago, tz)
    video_sec_7d = int(sum(daily_sec_7d.values()))
    practice_ms_7d = 0
    for a in attempts:
        if a.answered_at >= week_ago:
            ms = min(a.time_spent_ms, cap)
            practice_ms_7d += ms
            daily_sec_7d[local_date(a.answered_at)] += ms / 1000
    practice_sec_7d = practice_ms_7d // 1000
    total_sec_7d = sum(daily_sec_7d.values())
    max_day_sec_7d = max(daily_sec_7d.values(), default=0.0)
    finished = [s for s in sessions if s.finished_at is not None and s.finished_at <= now]
    ends = Counter(s.end_reason for s in finished)
    origins = Counter(s.origin for s in sessions)
    last_active = max(stamps) if stamps else None
    activity = {
        "first_active": local_date(min(stamps)).isoformat() if stamps else None,
        "last_active": local_date(last_active).isoformat() if last_active else None,
        "days_since_last_active": (today - local_date(last_active)).days if last_active else None,
        "days_since_first_active": (today - local_date(min(stamps))).days if stamps else None,
        "returned_after_gap_days": _returned_after_gap(active_dates, today),
        "sessions_7d": sum(1 for s in sessions if s.started_at >= week_ago),
        "active_days_7d": sum(1 for d in active_dates if 0 <= (today - d).days < 7),
        "active_days_30d": sum(1 for d in active_dates if 0 <= (today - d).days < 30),
        "study_minutes_7d": round((practice_sec_7d + video_sec_7d) / 60),
        "practice_minutes_7d": round(practice_sec_7d / 60),
        "video_minutes_7d": round(video_sec_7d / 60),
        "max_day_minutes_7d": round(max_day_sec_7d / 60),
        "max_day_share_7d": _rate(max_day_sec_7d, total_sec_7d),
        "sessions": {
            "total": len(sessions),
            "submitted": ends.get("submitted", 0),
            "abandoned": ends.get("abandoned", 0),
            "timeout": ends.get("timeout", 0),
            "open": len(sessions) - len(finished),
            "abandon_rate": _rate(ends.get("abandoned", 0) + ends.get("timeout", 0), len(finished)),
            "from_ai_plan": origins.get("ai_plan", 0),
            "self_chosen": origins.get("self", 0),
        },
    }

    # --- Hành vi (30 ngày gần nhất) -------------------------------------------------------
    since = now - timedelta(days=BEHAVIOR_WINDOW_DAYS)
    b_sessions = [s for s in sessions if s.mode in BEHAVIOR_MODES]
    b_session_ids = {s.id for s in b_sessions}
    b_attempts = [a for a in attempts if a.session_id in b_session_ids]
    w_attempts = [a for a in b_attempts if a.answered_at >= since]
    w_answered = [a for a in w_attempts if a.selected_option_id is not None]
    w_valid = [a for a in w_attempts if not a.is_rapid_guess]
    w_valid_answered = [a for a in w_valid if a.selected_option_id is not None]
    w_sessions = [s for s in b_sessions if s.started_at >= since]
    b_events = [e for e in events if e.session_id is None or e.session_id in b_session_ids]
    w_events = Counter(
        (e.type, e.session_id is not None) for e in b_events if e.created_at >= since
    )
    n_sessions = len(w_sessions)
    w_finished = [s for s in w_sessions if s.finished_at is not None and s.finished_at <= now]
    lesson_views = w_events[("open", False)]
    late_night = sum(_day_part(a.answered_at.astimezone(tz).hour) == "khuya" for a in w_attempts)
    # Bài đã rời: học xong, đã làm bài tập của bài, hoặc lâu không đụng tới. Bài đang xem dở không
    # tính là xem không hết. Chỉ lấy bài có đụng tới trong cửa sổ.
    last_touch: dict[int, datetime] = {}
    for e in events:
        if e.lesson_id is not None:
            last_touch[e.lesson_id] = e.created_at
    exercised = {questions[a.question_id].lesson_id for a in attempts}

    def left_lesson(lesson: Lesson) -> bool:
        p = progress.get(lesson.id)
        if p is None:
            return False
        if p.completed_at is not None or lesson.id in exercised:
            return True
        touched = last_touch.get(lesson.id)
        return touched is None or (today - local_date(touched)).days >= LEFT_LESSON_DAYS

    def watched_percent(lesson: Lesson) -> int | None:
        p = progress.get(lesson.id)
        if p is None or not lesson.duration_sec:
            return None
        return min(100, round(100 * p.watched_sec / lesson.duration_sec))

    def lesson_in_window(lesson: Lesson) -> bool:
        return lesson.id in last_touch and last_touch[lesson.id] >= since

    left_percents = [
        watched_percent(lesson)
        for lesson, _ in lessons
        if lesson.duration_sec and left_lesson(lesson) and lesson_in_window(lesson)
    ]
    passage_answered = [
        a for a in w_valid_answered if questions[a.question_id].passage_id is not None
    ]
    standalone_answered = [
        a for a in w_valid_answered if questions[a.question_id].passage_id is None
    ]
    w_by_skill: dict[int, list[Attempt]] = defaultdict(list)
    for a in w_attempts:
        w_by_skill[a.skill_id].append(a)
    opened_video_percents = [
        min(100, round(100 * progress[lesson.id].watched_sec / lesson.duration_sec))
        for lesson, _ in lessons
        if lesson.duration_sec and lesson.id in progress
    ]
    behavior = {
        "window_days": BEHAVIOR_WINDOW_DAYS,
        "answers": len(w_attempts),
        "rapid_guess_rate": _rate(sum(a.is_rapid_guess for a in w_answered), len(w_answered)),
        "skip_rate": _rate(sum(a.selected_option_id is None for a in w_attempts), len(w_attempts)),
        "answer_change_rate": _rate(sum(a.answer_changes > 0 for a in w_valid), len(w_valid)),
        "hint_rate": _rate(sum(a.used_hint for a in w_valid), len(w_valid)),
        "median_answer_sec": (
            round(median(a.time_spent_ms for a in w_valid_answered) / 1000, 1)
            if w_valid_answered
            else None
        ),
        "practice_sessions": n_sessions,
        "focus_lost_per_session": _rate(w_events[("focus_lost", True)], n_sessions),
        "idle_per_session": _rate(w_events[("idle_start", True)], n_sessions),
        "lesson_focus_lost": w_events[("focus_lost", False)],
        "lesson_idle": w_events[("idle_start", False)],
        "video_seeks": w_events[("seek", False)],
        "avg_video_watched_percent": (
            round(sum(opened_video_percents) / len(opened_video_percents))
            if opened_video_percents
            else None
        ),
        "time_of_day": dict(
            Counter(_day_part(a.answered_at.astimezone(tz).hour) for a in w_attempts)
        ),
        # Câu có đoạn văn hoặc bảng kèm theo cần đọc lâu hơn, nên tách riêng
        "median_answer_sec_passage": _median_sec(passage_answered),
        "median_answer_sec_standalone": _median_sec(standalone_answered),
        "answers_passage": len(passage_answered),
        "answers_standalone": len(standalone_answered),
        "late_night_share": _rate(late_night, len(w_attempts)),
        "answered": len(w_answered),
        "overall_correct_rate": _rate(sum(a.is_correct for a in w_valid), len(w_valid)),
        "finished_sessions": len(w_finished),
        "abandon_rate_30d": _rate(
            sum(s.end_reason in ("abandoned", "timeout") for s in w_finished), len(w_finished)
        ),
        "lesson_views": lesson_views,
        "lesson_focus_lost_per_view": _rate(w_events[("focus_lost", False)], lesson_views),
        "lesson_idle_per_view": _rate(w_events[("idle_start", False)], lesson_views),
        "left_lessons": len(left_percents),
        "left_lessons_watched_percent": (
            round(sum(left_percents) / len(left_percents)) if left_percents else None
        ),
        "late_session": _late_session(
            w_sessions, w_attempts, {q.id: q.difficulty for q in questions.values()}
        ),
        "by_skill": {s.code: _answer_stats(w_by_skill[s.id]) for s in skills if w_by_skill[s.id]},
    }
    two_weeks_ago = week_ago - timedelta(days=7)
    tail = now + timedelta(microseconds=1)
    week_compare = _week_compare(
        _week_stats(b_sessions, b_attempts, b_events, two_weeks_ago, week_ago, now),
        _week_stats(b_sessions, b_attempts, b_events, week_ago, tail, now),
    )

    # --- Theo kỹ năng ---------------------------------------------------------------------
    by_skill: dict[int, list[Attempt]] = defaultdict(list)
    for a in attempts:
        by_skill[a.skill_id].append(a)
    skills_out = []
    for s in skills:
        all_a = by_skill.get(s.id, [])
        v = [a for a in all_a if not a.is_rapid_guess]
        answered = [a for a in v if a.selected_option_id is not None]
        recent = v[-RECENT_N:]
        by_diff: dict[int, list[int]] = defaultdict(lambda: [0, 0])
        for a in v:
            d = questions[a.question_id].difficulty
            by_diff[d][0] += 1
            by_diff[d][1] += a.is_correct
        wrong_count: Counter[int] = Counter()
        wrong_last: dict[int, tuple[datetime, int]] = {}
        # Câu sai từ 2 lần trở lên: lần nào cũng chọn cùng một đáp án sai là dấu hiệu hiểu sai
        wrong_by_q: dict[int, set[int]] = defaultdict(set)
        wrong_times: Counter[int] = Counter()
        for a in answered:
            if not a.is_correct and a.selected_option_id is not None:
                wrong_count[a.selected_option_id] += 1
                wrong_last[a.selected_option_id] = (a.answered_at, a.id)
                wrong_by_q[a.question_id].add(a.selected_option_id)
                wrong_times[a.question_id] += 1
        top_wrong = sorted(
            wrong_count.items(),
            key=lambda item: (item[1], wrong_last[item[0]]),
            reverse=True,
        )[:TOP_WRONG]
        repeated = [q for q, n in wrong_times.items() if n >= 2]
        last = all_a[-1].answered_at if all_a else None
        skills_out.append(
            {
                "skill": s.code,
                "name": s.name,
                "prerequisites": sorted(prereqs[s.id]),
                "sample": _sample(len(v)),
                "answers": len(v),
                "correct_rate": _rate(sum(a.is_correct for a in v), len(v)),
                "recent_answers": len(recent),
                "recent_correct_rate": _rate(sum(a.is_correct for a in recent), len(recent)),
                "by_difficulty": {
                    str(d): {"answers": n, "correct": c} for d, (n, c) in sorted(by_diff.items())
                },
                "median_answer_sec": (
                    round(median(a.time_spent_ms for a in answered) / 1000, 1) if answered else None
                ),
                "hint_rate": _rate(sum(a.used_hint for a in v), len(v)),
                "answer_change_rate": _rate(sum(a.answer_changes > 0 for a in v), len(v)),
                "skipped": sum(a.selected_option_id is None for a in v),
                "rapid_guesses_excluded": len(all_a) - len(v),
                "last_practiced": local_date(last).isoformat() if last else None,
                "days_since_practice": (today - local_date(last)).days if last else None,
                "repeated_wrong": {
                    "questions": len(repeated),
                    "same_choice": sum(len(wrong_by_q[q]) == 1 for q in repeated),
                },
                "frequent_wrong_choices": [
                    {
                        "question": questions[options[oid].question_id].code,
                        "chosen": options[oid].label,
                        "times": times,
                        "why_wrong": options[oid].rationale[:WHY_WRONG_MAX],
                    }
                    for oid, times in top_wrong
                ],
            }
        )

    # --- Theo bài -------------------------------------------------------------------------
    lesson_valid: dict[int, list[Attempt]] = defaultdict(list)
    for a in valid:
        lid = questions[a.question_id].lesson_id
        if lid is not None:
            lesson_valid[lid].append(a)
    lessons_out = []
    for lesson, unit in lessons:
        p = progress.get(lesson.id)
        if p is None:
            state = "not_started"
        elif p.completed_at is not None:
            state = "completed"
        else:
            state = "opened"
        ex = lesson_valid.get(lesson.id, [])
        lessons_out.append(
            {
                "lesson": lesson.code,
                "title": lesson.title,
                "unit": unit.code,
                "skills": sorted(lesson_skills[lesson.id]),
                "state": state,
                "completed_via": p.completed_via if p else None,
                "watched_percent": watched_percent(lesson),
                "left": left_lesson(lesson),
                "in_window": lesson_in_window(lesson),
                "exercise_answers": len(ex),
                "exercise_correct_rate": _rate(sum(a.is_correct for a in ex), len(ex)),
            }
        )

    # --- Phiên gần đây --------------------------------------------------------------------
    answered_in: Counter[int] = Counter(a.session_id for a in attempts)
    rapid_in: Counter[int] = Counter(a.session_id for a in attempts if a.is_rapid_guess)
    recent_sessions = [
        {
            "date": local_date(s.started_at).isoformat(),
            "mode": s.mode,
            "origin": s.origin,
            "end": s.end_reason if (s.finished_at is not None and s.finished_at <= now) else "open",
            "total": s.total,
            "answered": answered_in[s.id],
            "correct": s.correct,
            "rapid_guesses": rapid_in[s.id],
            "active_min": round(s.active_sec / 60, 1),
        }
        for s in reversed(sessions[-RECENT_SESSIONS:])
    ]

    return {
        "profile_version": PROFILE_VERSION,
        "generated_at": now.astimezone(tz).isoformat(timespec="minutes"),
        "today": today.isoformat(),
        "learner": {
            "id": user_id,
            "name": user.full_name if user else None,
            "enrolled": local_date(enrollment.enrolled_at).isoformat() if enrollment else None,
        },
        "course": {"code": course.code, "title": course.title},
        "goal": goal_out,
        "activity": activity,
        "behavior": behavior,
        "week_compare": week_compare,
        "skills": skills_out,
        "lessons": lessons_out,
        "recent_sessions": recent_sessions,
        "data_quality": {
            "answers_total": len(attempts),
            "rapid_guesses_excluded": len(attempts) - len(valid),
            "min_sample": MIN_SAMPLE,
            "note": "correct_rate bỏ câu đoán mò; câu bỏ qua tính là sai; "
            "sample=low nghĩa là chưa đủ dữ liệu để kết luận",
        },
    }
