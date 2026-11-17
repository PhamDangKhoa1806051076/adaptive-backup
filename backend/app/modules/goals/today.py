"""Kế hoạch "Hôm nay": danh sách việc trong ngày, dựng theo mục tiêu của người học.

Dựng một lần mỗi ngày (giờ địa phương) rồi lưu, để người học thấy việc nào đã xong. Dựng lại
khi mục tiêu đổi hoặc vừa làm xong kiểm tra đầu vào.

Thứ tự việc:
- phiên đang dở;
- gợi ý của luật lộ trình (bài giảng, luyện kỹ năng đang học, ôn đến hạn, chậm lại...);
- ôn các kỹ năng đến hạn khác;
- kiểm tra chương khi mọi kỹ năng của chương đã khá (p ≥ 0,7) mà chưa đạt;
- thi thử khi còn ≤ 14 ngày đến ngày thi (3 ngày một lần), hoặc mỗi tuần khi đã luyện đủ;
- luyện thêm kỹ năng yếu nhất cho đủ số phút.
Còn ≤ 14 ngày đến ngày thi thì thi thử và ôn lên trước. Số phút mỗi ngày lấy từ mục tiêu; nếu
đang thiếu so với mục tiêu thì nâng lên số phút cần mỗi ngày (tối đa MAX_BUDGET_MINUTES).

Đánh dấu xong tính lúc đọc, từ hoạt động trong ngày: bài giảng hoàn thành, đủ nửa số câu luyện
của kỹ năng (ngoài bài kiểm tra), bài kiểm tra/thi thử đã nộp, phiên dở đã xong.
"""

import math
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.activity import Attempt, PracticeMode, PracticeSession
from app.models.goal import DailyPlan, LearnerGoal
from app.models.learning import Lesson, LessonProgress
from app.models.path import ReasonCode
from app.modules.analytics import metrics
from app.modules.analytics import service as analytics_service
from app.modules.content import service as content_service
from app.modules.goals import service as goal_service
from app.modules.goals.schemas import TodayOut, TodayTaskOut
from app.modules.path import policy
from app.modules.path import service as path_service

DEFAULT_BUDGET_MINUTES = 20
MAX_BUDGET_MINUTES = 120
MAX_TASKS = 6
PRACTICE_SIZE = 10
REVIEW_SIZE = 5
MAX_EXTRA_REVIEWS = 2
UNIT_READY_P = 0.7
EXAM_SOON_DAYS = 14
MOCK_EVERY_DAYS_SOON = 3
MOCK_EVERY_DAYS = 7
MOCK_MIN_ATTEMPTS = 30
MOCK_MINUTES = 15
DEFAULT_LESSON_SEC = 300
MAX_LESSONS = 2
OVER_BUDGET_SLACK = 10

# Mode tính là luyện kỹ năng khi xét "đã xong" (bài kiểm tra không tính)
_PRACTICE_MODES = (PracticeMode.PRACTICE, PracticeMode.ADAPTIVE)


def _day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=analytics_service.local_tz()).astimezone(UTC)


def _questions_minutes(n: int, seconds_per_question: int) -> int:
    return max(1, math.ceil(n * seconds_per_question / 60))


def _latest_placement_finish(db: Session, user_id: int, subject_id: int) -> datetime | None:
    return db.scalar(
        select(func.max(PracticeSession.finished_at)).where(
            PracticeSession.user_id == user_id,
            PracticeSession.subject_id == subject_id,
            PracticeSession.mode == PracticeMode.PLACEMENT,
        )
    )


def _last_finished(db: Session, user_id: int, subject_id: int, mode: PracticeMode):
    return db.scalar(
        select(func.max(PracticeSession.finished_at)).where(
            PracticeSession.user_id == user_id,
            PracticeSession.subject_id == subject_id,
            PracticeSession.mode == mode,
        )
    )


def build_tasks(
    db: Session,
    user_id: int,
    subject_id: int,
    now: datetime,
    budget: int,
    seconds_per_question: int,
    days_left: int | None,
) -> list[TodayTaskOut]:
    state = path_service.load_learner_state(db, user_id, subject_id)
    skills = {s.skill_id: s for s in state.skills}
    if not skills:
        return []
    suggestions = policy.recommend(state, now, path_service.policy_config(), limit=4)
    practice_min = _questions_minutes(PRACTICE_SIZE, seconds_per_question)
    review_min = _questions_minutes(REVIEW_SIZE, seconds_per_question)

    lesson_sec = dict(
        db.execute(
            select(Lesson.id, Lesson.duration_sec).where(
                Lesson.id.in_([s.lesson_id for s in state.skills if s.lesson_id])
            )
        ).all()
    )

    def skill_task(kind: str, reason: str, skill_id: int) -> TodayTaskOut:
        size = REVIEW_SIZE if kind == "review" else PRACTICE_SIZE
        return TodayTaskOut(
            key=f"{kind}-{skill_id}",
            kind=kind,
            reason=reason,
            skill_id=skill_id,
            skill_name=skills[skill_id].name,
            size=size,
            minutes=review_min if kind == "review" else practice_min,
        )

    # 1. Phiên đang dở
    resume: list[TodayTaskOut] = []
    if state.open_session is not None:
        left = max(1, state.open_session.total - state.open_session.answered)
        resume.append(
            TodayTaskOut(
                key=f"resume-{state.open_session.id}",
                kind="resume",
                reason=ReasonCode.RESUME.value,
                session_id=state.open_session.id,
                size=left,
                minutes=_questions_minutes(left, seconds_per_question),
            )
        )

    # 2. Gợi ý của luật lộ trình
    main: list[TodayTaskOut] = []
    for s in suggestions:
        if s.action == "resume" or s.skill_id is None:
            continue
        if s.action == "lesson" and s.lesson_id is not None:
            sec = lesson_sec.get(s.lesson_id) or DEFAULT_LESSON_SEC
            main.append(
                TodayTaskOut(
                    key=f"lesson-{s.lesson_id}",
                    kind="lesson",
                    reason=s.reason.value,
                    skill_id=s.skill_id,
                    skill_name=skills[s.skill_id].name,
                    lesson_id=s.lesson_id,
                    # Xem video + đọc lý thuyết + vài câu bài tập
                    minutes=max(5, math.ceil(sec / 60) + 3),
                )
            )
        else:
            review = s.reason in (
                ReasonCode.REVIEW_DUE,
                ReasonCode.REVIEW_FIRST,
                ReasonCode.EARLY_REVIEW,
            )
            main.append(skill_task("review" if review else "practice", s.reason.value, s.skill_id))

    # 3. Ôn đến hạn, quá hạn lâu nhất trước
    due = sorted(
        (s for s in state.skills if s.due_at is not None and s.due_at <= now),
        key=lambda s: (s.due_at, s.skill_id),
    )
    reviews = [
        skill_task("review", ReasonCode.REVIEW_DUE.value, s.skill_id)
        for s in due[: MAX_EXTRA_REVIEWS + 2]
    ]

    # 4. Kiểm tra chương: chương đầu tiên đủ điều kiện mà chưa đạt
    unit_tasks: list[TodayTaskOut] = []
    for unit in content_service.list_units(db, user_id, subject_id) or []:
        if not unit.skill_ids or (unit.test and unit.test.passed):
            continue
        if all(skills[i].p >= UNIT_READY_P for i in unit.skill_ids if i in skills):
            unit_tasks.append(
                TodayTaskOut(
                    key=f"unit-{unit.id}",
                    kind="unit_test",
                    reason="UNIT_READY",
                    unit_id=unit.id,
                    unit_title=unit.title,
                    size=10,
                    minutes=practice_min,
                )
            )
            break

    # 5. Thi thử
    mock_tasks: list[TodayTaskOut] = []
    last_mock = _last_finished(db, user_id, subject_id, PracticeMode.MOCK)
    exam_soon = days_left is not None and 0 <= days_left <= EXAM_SOON_DAYS
    attempts = sum(s.attempts for s in state.skills)
    if exam_soon:
        if last_mock is None or now - last_mock >= timedelta(days=MOCK_EVERY_DAYS_SOON):
            mock_tasks.append(
                TodayTaskOut(
                    key="mock", kind="mock", reason="EXAM_SOON", size=20, minutes=MOCK_MINUTES
                )
            )
    elif attempts >= MOCK_MIN_ATTEMPTS and (
        last_mock is None or now - last_mock >= timedelta(days=MOCK_EVERY_DAYS)
    ):
        mock_tasks.append(
            TodayTaskOut(
                key="mock", kind="mock", reason="WEEKLY_MOCK", size=20, minutes=MOCK_MINUTES
            )
        )

    # 6. Luyện thêm kỹ năng yếu nhất
    fill = [
        skill_task("practice", "GOAL_GAP", s.skill_id)
        for s in policy.unlocked_weakest_first(skills)
    ]

    ordered = (
        resume + mock_tasks + reviews + main + unit_tasks + fill
        if exam_soon
        else resume + main + reviews + unit_tasks + mock_tasks + fill
    )
    tasks: list[TodayTaskOut] = []
    seen_keys: set[str] = set()
    seen_skills: set[int] = set()
    extra_reviews = 0
    lessons = 0
    total = 0
    for task in ordered:
        if len(tasks) >= MAX_TASKS:
            break
        if task.key in seen_keys:
            continue
        # Mỗi kỹ năng chỉ một việc luyện/ôn (bài giảng của kỹ năng vẫn đi kèm được)
        if task.kind in ("practice", "review") and task.skill_id in seen_skills:
            continue
        # Nhiều nhất MAX_LESSONS bài giảng mỗi ngày để còn thời gian luyện
        if task.kind == "lesson" and lessons >= MAX_LESSONS:
            continue
        # Việc làm vượt quá số phút nhiều thì bỏ, thử việc ngắn hơn
        if tasks and task.kind != "resume" and total + task.minutes > budget + OVER_BUDGET_SLACK:
            continue
        is_extra_review = task.kind == "review" and task.reason == ReasonCode.REVIEW_DUE.value
        if is_extra_review and task not in main:
            if extra_reviews >= MAX_EXTRA_REVIEWS:
                continue
            extra_reviews += 1
        # Đã đủ phút thì chỉ thêm phiên dở, việc chính đầu tiên và việc thi/kiểm tra quan trọng
        if total >= budget and tasks and task.kind not in ("resume",):
            if not (exam_soon and task.kind == "mock"):
                break
        tasks.append(task)
        lessons += task.kind == "lesson"
        seen_keys.add(task.key)
        if task.kind in ("practice", "review") and task.skill_id is not None:
            seen_skills.add(task.skill_id)
        total += task.minutes
    return tasks


def _mark_done(
    db: Session,
    user_id: int,
    subject_id: int,
    tasks: list[TodayTaskOut],
    since: datetime,
) -> None:
    lesson_ids = [t.lesson_id for t in tasks if t.kind == "lesson" and t.lesson_id]
    done_lessons = set(
        db.scalars(
            select(LessonProgress.lesson_id).where(
                LessonProgress.user_id == user_id,
                LessonProgress.lesson_id.in_(lesson_ids),
                LessonProgress.completed_at >= since,
            )
        )
        if lesson_ids
        else []
    )
    practiced = dict(
        db.execute(
            select(Attempt.skill_id, func.count(Attempt.id))
            .join(PracticeSession, PracticeSession.id == Attempt.session_id)
            .where(
                Attempt.user_id == user_id,
                PracticeSession.subject_id == subject_id,
                PracticeSession.mode.in_(_PRACTICE_MODES),
                Attempt.answered_at >= since,
            )
            .group_by(Attempt.skill_id)
        ).all()
    )
    finished = db.execute(
        select(PracticeSession.mode, PracticeSession.unit_id).where(
            PracticeSession.user_id == user_id,
            PracticeSession.subject_id == subject_id,
            PracticeSession.finished_at >= since,
        )
    ).all()
    mock_done = any(mode == PracticeMode.MOCK for mode, _ in finished)
    units_done = {uid for mode, uid in finished if mode == PracticeMode.UNIT_TEST}
    resume_ids = [t.session_id for t in tasks if t.kind == "resume" and t.session_id]
    resumed = set(
        db.scalars(
            select(PracticeSession.id).where(
                PracticeSession.id.in_(resume_ids), PracticeSession.finished_at.is_not(None)
            )
        )
        if resume_ids
        else []
    )
    for t in tasks:
        if t.kind == "lesson":
            t.done = t.lesson_id in done_lessons
        elif t.kind in ("practice", "review"):
            need = math.ceil((t.size or PRACTICE_SIZE) / 2)
            t.done = practiced.get(t.skill_id, 0) >= need
        elif t.kind == "unit_test":
            t.done = t.unit_id in units_done
        elif t.kind == "mock":
            t.done = mock_done
        elif t.kind == "resume":
            t.done = t.session_id in resumed


def get_today(db: Session, user_id: int, subject_id: int, now: datetime | None = None) -> TodayOut:
    now = now or datetime.now(UTC)
    plan = goal_service.get_plan(db, user_id, subject_id, now)
    goal = db.scalar(
        select(LearnerGoal).where(
            LearnerGoal.user_id == user_id, LearnerGoal.subject_id == subject_id
        )
    )
    budget = goal.daily_minutes if goal else DEFAULT_BUDGET_MINUTES
    if plan.status == "behind" and plan.minutes_needed_per_day:
        budget = max(budget, min(MAX_BUDGET_MINUTES, plan.minutes_needed_per_day))
    day = metrics.local_day(now, analytics_service.local_tz())

    stored = db.scalar(
        select(DailyPlan).where(
            DailyPlan.user_id == user_id,
            DailyPlan.subject_id == subject_id,
            DailyPlan.day == day,
        )
    )
    changed_at = [
        t
        for t in (
            goal.updated_at if goal else None,
            _latest_placement_finish(db, user_id, subject_id),
        )
        if t is not None
    ]
    stale = stored is None or any(stored.created_at < t for t in changed_at)
    if stale:
        tasks = build_tasks(
            db,
            user_id,
            subject_id,
            now,
            budget,
            plan.seconds_per_question,
            plan.days_left,
        )
        payload = [t.model_dump(exclude={"done"}) for t in tasks]
        if stored is None:
            stored = DailyPlan(
                user_id=user_id,
                subject_id=subject_id,
                day=day,
                budget_minutes=budget,
                tasks=payload,
                created_at=now,
            )
            db.add(stored)
        else:
            stored.budget_minutes = budget
            stored.tasks = payload
            stored.created_at = now
        db.commit()
    else:
        tasks = [TodayTaskOut.model_validate(t) for t in stored.tasks]

    _mark_done(db, user_id, subject_id, tasks, _day_start(day))
    return TodayOut(
        subject_id=subject_id,
        day=day,
        budget_minutes=stored.budget_minutes,
        planned_minutes=sum(t.minutes for t in tasks),
        done_minutes=sum(t.minutes for t in tasks if t.done),
        plan_status=plan.status,
        days_left=plan.days_left,
        tasks=tasks,
    )
