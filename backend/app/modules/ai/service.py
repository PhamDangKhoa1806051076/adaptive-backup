"""Đọc kết quả AI cho màn hình; cảnh báo nghỉ học, tiến độ câu tính ngay lúc mở trang."""

from collections import defaultdict
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import Attempt, LearnerGoal, LearningEvent, PracticeSession
from app.models.ai import AiRun, BehaviorInsight, ScorePrediction, SkillAssessment
from app.models.content import Skill
from app.models.user import Enrollment, User
from app.modules.ai.behavior import MIN_ANSWERS, behavior_fingerprint
from app.modules.ai.mastery import has_enough_data as has_enough_mastery_data
from app.modules.ai.mastery import mastery_fingerprint
from app.modules.ai.queue import enqueue
from app.modules.ai.schemas import (
    AttentionItemOut,
    AttentionLearnerOut,
    BehaviorAnalysisOut,
    ChangeOut,
    DismissedSignalOut,
    InactivityAlertOut,
    InsightFeedbackIn,
    InsightOut,
    MasteryOut,
    PredictionOut,
    RefreshOut,
    SkillAssessmentOut,
)
from app.modules.ai.thresholds import DEFAULT_THRESHOLDS
from app.modules.profile.builder import BEHAVIOR_MODES, BEHAVIOR_WINDOW_DAYS

DONE = ("ok", "fixed")
PENDING = ("queued", "running")
SEVERITY_RANK = {"high": 0, "medium": 1, "low": 2}
EXAM_SOON_DAYS = 14  # nghỉ lâu mà sắp thi thì nghiêm trọng hơn

# (tên hiển thị, có viết dạng phần trăm không)
CHANGE_LABELS = {
    "rapid_guess_rate": ("Tỉ lệ đoán mò", True),
    "abandon_rate": ("Tỉ lệ bỏ dở phiên", True),
    "focus_lost_per_session": ("Số lần rời tab mỗi phiên", False),
    "correct_rate": ("Tỉ lệ đúng", True),
    "skip_rate": ("Tỉ lệ bỏ qua câu", True),
    "hint_rate": ("Tỉ lệ mở gợi ý", True),
    "answer_change_rate": ("Tỉ lệ đổi đáp án", True),
}

# Lần chạy có kết quả thật (không phải lần "chưa đủ dữ liệu")
HAS_RESULT = AiRun.output["result"]["summary"].astext.is_not(None)
HAS_MASTERY_RESULT = AiRun.output["result"]["skills"].astext.is_not(None)
HISTORY_N = 10


def _latest(db: Session, user_id: int, course_id: int, task: str, *conditions) -> AiRun | None:
    return db.scalar(
        select(AiRun)
        .where(
            AiRun.user_id == user_id,
            AiRun.course_id == course_id,
            AiRun.task == task,
            *conditions,
        )
        .order_by(AiRun.id.desc())
        .limit(1)
    )


def _today(now: datetime) -> date:
    return now.astimezone(ZoneInfo(settings.APP_TIMEZONE)).date()


def count_answers(db: Session, user_id: int, course_id: int, now: datetime | None = None) -> int:
    """Số câu dùng để xét hành vi: đúng bằng behavior.answers trong hồ sơ."""
    now = now or datetime.now(UTC)
    return db.scalar(
        select(func.count(Attempt.id))
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(
            Attempt.user_id == user_id,
            PracticeSession.course_id == course_id,
            PracticeSession.mode.in_(BEHAVIOR_MODES),
            Attempt.answered_at >= now - timedelta(days=BEHAVIOR_WINDOW_DAYS),
            Attempt.answered_at <= now,
        )
    )


# --- Nghỉ học lâu -------------------------------------------------------------------------------


def inactivity_alerts(
    db: Session, course_id: int, user_ids: list[int], now: datetime | None = None
) -> dict[int, InactivityAlertOut]:
    """Ai đã nghỉ lâu trong khóa. Không báo khi chưa học lần nào, đã rời hoặc xong khóa, đã qua
    ngày thi."""
    now = now or datetime.now(UTC)
    tz = ZoneInfo(settings.APP_TIMEZONE)
    last: dict[int, datetime] = {}
    for query in (
        select(Attempt.user_id, func.max(Attempt.answered_at))
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(
            PracticeSession.course_id == course_id,
            Attempt.user_id.in_(user_ids),
            Attempt.answered_at <= now,
        )
        .group_by(Attempt.user_id),
        select(LearningEvent.user_id, func.max(LearningEvent.created_at))
        .where(
            LearningEvent.course_id == course_id,
            LearningEvent.user_id.in_(user_ids),
            LearningEvent.created_at <= now,
        )
        .group_by(LearningEvent.user_id),
    ):
        for user_id, at in db.execute(query).all():
            last[user_id] = max(at, last.get(user_id, at))
    active = set(
        db.scalars(
            select(Enrollment.user_id).where(
                Enrollment.course_id == course_id,
                Enrollment.user_id.in_(user_ids),
                Enrollment.role == "learner",
                Enrollment.status == "active",
            )
        ).all()
    )
    exams = dict(
        db.execute(
            select(LearnerGoal.user_id, LearnerGoal.exam_date).where(
                LearnerGoal.course_id == course_id, LearnerGoal.user_id.in_(user_ids)
            )
        ).all()
    )
    today = _today(now)
    out = {}
    for user_id in active & set(last):
        days = (today - last[user_id].astimezone(tz).date()).days
        exam = exams.get(user_id)
        days_left = (exam - today).days if exam else None
        if days < DEFAULT_THRESHOLDS.inactive_days or (days_left is not None and days_left < 0):
            continue
        soon = days_left is not None and days_left <= EXAM_SOON_DAYS
        message = f"Đã nghỉ học {days} ngày"
        if days_left is not None:
            message += f", còn {days_left} ngày tới kỳ thi"
        out[user_id] = InactivityAlertOut(
            days_inactive=days,
            days_left=days_left,
            severity="high" if soon else "medium",
            message=message + ".",
            suggestion="Bắt đầu lại bằng một phiên ngắn 5 câu ở kỹ năng quen thuộc.",
        )
    return out


# --- Kết quả phân tích hành vi ------------------------------------------------------------------


def _changes(run: AiRun) -> list[ChangeOut]:
    out = []
    for metric, c in ((run.input or {}).get("week") or {}).items():
        label, as_percent = CHANGE_LABELS.get(metric, (metric, False))

        def show(v: float, as_percent: bool = as_percent) -> str:
            return f"{round(v * 100)}%" if as_percent else f"{v:g}".replace(".", ",")

        better = c.get("better")
        out.append(
            ChangeOut(
                metric=metric,
                prev=c["prev"],
                now=c["now"],
                n_prev=c["n_prev"],
                n_now=c["n_now"],
                direction=None if better is None else "improved" if better else "worsened",
                text=f"{label}: {show(c['prev'])} → {show(c['now'])}",
            )
        )
    return out


def _insight_out(r: BehaviorInsight) -> InsightOut:
    return InsightOut(
        id=r.id,
        kind=r.kind,
        severity=r.severity,
        summary=r.summary,
        cause=r.cause,
        impact=r.impact,
        suggestion=r.suggestion,
        evidence=r.evidence,
        user_feedback=r.user_feedback,
        feedback_reason_code=r.feedback_reason_code,
        feedback_note=r.feedback_note,
    )


def _status_flags(db: Session, user_id: int, course_id: int, task: str) -> dict[str, bool]:
    key = (db, user_id, course_id, task)
    last = _latest(*key, AiRun.status.in_((*DONE, "failed")))
    return {
        "pending": _latest(*key, AiRun.status.in_(PENDING)) is not None,
        "last_failed": last is not None and last.status == "failed",
    }


def behavior_analysis(
    db: Session, user_id: int, course_id: int, now: datetime | None = None
) -> BehaviorAnalysisOut:
    key = (db, user_id, course_id, "behavior")
    common = {
        **_status_flags(*key),
        "answers_count": count_answers(db, user_id, course_id, now),
        "min_answers": MIN_ANSWERS,
        "inactivity_alert": inactivity_alerts(db, course_id, [user_id], now).get(user_id),
    }
    # Đã từng có kết quả thì giữ kết quả đó, kể cả khi lần gần nhất chưa đủ dữ liệu hoặc lỗi
    done = _latest(*key, AiRun.status.in_(DONE), HAS_RESULT)
    if done is None:
        empty = _latest(*key, AiRun.status.in_(DONE))
        if empty is None:
            return BehaviorAnalysisOut(state="none", **common)
        return BehaviorAnalysisOut(
            state="insufficient_data", generated_at=empty.finished_at, **common
        )
    rows = db.scalars(
        select(BehaviorInsight)
        .where(BehaviorInsight.run_id == done.id)
        .order_by(BehaviorInsight.id)
    ).all()
    result = done.output["result"]
    return BehaviorAnalysisOut(
        state="ready",
        summary=result["summary"],
        insights=[_insight_out(r) for r in rows],
        generated_at=done.finished_at,
        analyzed_until=done.started_at,
        model=done.model,
        changes=_changes(done),
        dismissed_signals=[
            DismissedSignalOut(kind=x["kind"], reason=x["reason"])
            for x in result.get("dismissed_signals", [])
        ],
        deferred=result.get("deferred", []),
        **common,
    )


def _request_refresh(
    db: Session,
    user_id: int,
    course_id: int,
    task: str,
    enough_data: bool,
    fingerprint: Callable[[], str],
) -> RefreshOut:
    """Người học xin AI chạy lại: chỉ xếp việc khi đủ dữ liệu và có gì mới để đọc."""
    key = (db, user_id, course_id, task)
    if not enough_data:
        return RefreshOut(queued=False, reason="insufficient_data")
    if _latest(*key, AiRun.status.in_(PENDING)) is not None:
        return RefreshOut(queued=False, reason="already_pending")
    last = _latest(*key, AiRun.status.in_((*DONE, "failed")), AiRun.trigger != "eval")
    if last is not None and last.status in DONE:
        if (last.input or {}).get("_fingerprint") == fingerprint():
            return RefreshOut(queued=False, reason="up_to_date")
    run = enqueue(db, user_id, course_id, task, "user_click")
    db.commit()
    if run is None:
        return RefreshOut(queued=False, reason="already_pending")
    return RefreshOut(queued=True, reason="queued")


def request_behavior_refresh(
    db: Session, user_id: int, course_id: int, now: datetime | None = None
) -> RefreshOut:
    """Người học xin phân tích hành vi lại: chỉ xếp việc khi có gì mới để đọc."""
    return _request_refresh(
        db,
        user_id,
        course_id,
        "behavior",
        count_answers(db, user_id, course_id, now) >= MIN_ANSWERS,
        lambda: behavior_fingerprint(db, user_id, course_id, now),
    )


def request_mastery_refresh(
    db: Session, user_id: int, course_id: int, now: datetime | None = None
) -> RefreshOut:
    """Người học xin đánh giá năng lực lại: chỉ xếp việc khi có gì mới để đọc."""
    return _request_refresh(
        db,
        user_id,
        course_id,
        "mastery",
        has_enough_mastery_data(db, user_id, course_id, now),
        lambda: mastery_fingerprint(db, user_id, course_id, now),
    )


def save_insight_feedback(
    db: Session, user_id: int, insight_id: int, data: InsightFeedbackIn
) -> InsightOut:
    row = db.get(BehaviorInsight, insight_id)
    if row is None or row.user_id != user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy nhận định")
    row.user_feedback = data.feedback
    row.feedback_reason_code = data.reason_code if data.feedback == "disagree" else None
    row.feedback_note = data.note or None
    row.feedback_at = datetime.now(UTC)
    db.commit()
    return _insight_out(row)


# --- Giảng viên ---------------------------------------------------------------------------------


def attention_learners(
    db: Session,
    course_id: int,
    kind: str | None = None,
    severity: str | None = None,
    now: datetime | None = None,
) -> list[AttentionLearnerOut]:
    """Học viên cần chú ý: nhận định mới nhất của AI và cảnh báo nghỉ học, nặng xếp trước."""
    names = dict(
        db.execute(
            select(User.id, User.full_name)
            .join(Enrollment, Enrollment.user_id == User.id)
            .where(
                Enrollment.course_id == course_id,
                Enrollment.role == "learner",
                Enrollment.status == "active",
            )
        ).all()
    )
    ids = list(names)
    runs = {
        r.user_id: r
        for r in db.scalars(
            select(AiRun)
            .where(
                AiRun.user_id.in_(ids),
                AiRun.course_id == course_id,
                AiRun.task == "behavior",
                AiRun.status.in_(DONE),
                HAS_RESULT,
            )
            .ext(distinct_on(AiRun.user_id))
            .order_by(AiRun.user_id, AiRun.id.desc())
        ).all()
    }
    insights: dict[int, list[BehaviorInsight]] = defaultdict(list)
    for r in db.scalars(
        select(BehaviorInsight)
        .where(BehaviorInsight.run_id.in_([r.id for r in runs.values()]))
        .order_by(BehaviorInsight.id)
    ).all():
        insights[r.user_id].append(r)
    alerts = inactivity_alerts(db, course_id, ids, now)

    out = []
    for user_id in ids:
        alert, run = alerts.get(user_id), runs.get(user_id)
        items = [
            AttentionItemOut(kind=r.kind, severity=r.severity)
            for r in insights[user_id]
            if r.kind != "inactive"  # bản cũ do AI viết; nay do code tính
        ]
        if alert is not None:
            items.insert(0, AttentionItemOut(kind="inactive", severity=alert.severity))
        matched = [
            x
            for x in items
            if (kind is None or x.kind == kind) and (severity is None or x.severity == severity)
        ]
        if not matched:
            continue
        # Chỉ còn cảnh báo nghỉ học: không hiện nhận xét cũ ("chưa thấy điểm nào đáng lo")
        ai_found = any(x.kind != "inactive" for x in items)
        out.append(
            AttentionLearnerOut(
                user_id=user_id,
                full_name=names[user_id],
                top_severity=min((x.severity for x in items), key=SEVERITY_RANK.get),
                kinds=[x.kind for x in items],
                items=items,
                summary=run.output["result"]["summary"] if ai_found else alert.message,
                inactivity_alert=alert,
                generated_at=run.finished_at if ai_found else None,
            )
        )
    out.sort(key=lambda x: (SEVERITY_RANK[x.top_severity], x.full_name, x.user_id))
    return out


# --- Kết quả đánh giá năng lực và dự đoán ------------------------------------------------------


def _prediction_out(p: ScorePrediction) -> PredictionOut:
    return PredictionOut(
        low=p.predicted_low,
        high=p.predicted_high,
        reason=p.reason,
        created_at=p.created_at,
        actual_percent=p.actual_percent,
    )


def mastery_analysis(db: Session, user_id: int, course_id: int) -> MasteryOut:
    key = (db, user_id, course_id, "mastery")
    flags = _status_flags(*key)
    done = _latest(*key, AiRun.status.in_(DONE), HAS_MASTERY_RESULT)
    if done is None:
        empty = _latest(*key, AiRun.status.in_(DONE))
        if empty is None:
            return MasteryOut(state="none", **flags)
        return MasteryOut(
            state="insufficient_data",
            generated_at=empty.finished_at,
            model=empty.model,
            **flags,
        )
    common = {"generated_at": done.finished_at, "model": done.model, **flags}
    rows = db.execute(
        select(SkillAssessment, Skill)
        .join(Skill, Skill.id == SkillAssessment.skill_id)
        .where(SkillAssessment.run_id == done.id)
        .order_by(Skill.position, Skill.id)
    ).all()
    prediction = db.scalar(select(ScorePrediction).where(ScorePrediction.run_id == done.id))
    history = db.scalars(
        select(ScorePrediction)
        .where(
            ScorePrediction.user_id == user_id,
            ScorePrediction.course_id == course_id,
            ScorePrediction.actual_percent.is_not(None),
        )
        .order_by(ScorePrediction.id.desc())
        .limit(HISTORY_N)
    ).all()
    return MasteryOut(
        state="ready",
        skills=[
            SkillAssessmentOut(
                skill_id=sk.id,
                skill=sk.code,
                name=sk.name,
                level=a.level,
                confidence=a.confidence,
                main_error=a.main_error,
                reason=a.reason,
                evidence=a.evidence,
            )
            for a, sk in rows
        ],
        prediction=_prediction_out(prediction) if prediction else None,
        history=[_prediction_out(p) for p in history],
        **common,
    )
