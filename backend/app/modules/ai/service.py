"""Đọc kết quả AI cho màn hình."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.ai import AiRun, BehaviorInsight, ScorePrediction, SkillAssessment
from app.models.content import Skill
from app.modules.ai.schemas import (
    BehaviorAnalysisOut,
    InsightOut,
    MasteryOut,
    PredictionOut,
    SkillAssessmentOut,
)

DONE = ("ok", "fixed")
PENDING = ("queued", "running")


HISTORY_N = 10


def _latest(db: Session, user_id: int, course_id: int, task: str) -> tuple[AiRun | None, dict]:
    """Lần chạy xong gần nhất (ok/fixed) và các cờ đang chờ / lần gần nhất bị lỗi."""
    runs = select(AiRun).where(
        AiRun.user_id == user_id, AiRun.course_id == course_id, AiRun.task == task
    )
    pending = db.scalar(runs.where(AiRun.status.in_(PENDING)).limit(1)) is not None
    last = db.scalar(runs.where(AiRun.status.in_((*DONE, "failed"))).order_by(AiRun.id.desc()))
    done = db.scalar(runs.where(AiRun.status.in_(DONE)).order_by(AiRun.id.desc()))
    flags = {"pending": pending, "last_failed": last is not None and last.status == "failed"}
    return done, flags


def behavior_analysis(db: Session, user_id: int, course_id: int) -> BehaviorAnalysisOut:
    done, flags = _latest(db, user_id, course_id, "behavior")
    pending, last_failed = flags["pending"], flags["last_failed"]
    if done is None:
        return BehaviorAnalysisOut(state="none", pending=pending, last_failed=last_failed)
    common = {
        "generated_at": done.finished_at,
        "model": done.model,
        "pending": pending,
        "last_failed": last_failed,
    }
    if (done.output or {}).get("insufficient_data"):
        return BehaviorAnalysisOut(state="insufficient_data", **common)
    rows = db.scalars(
        select(BehaviorInsight)
        .where(BehaviorInsight.run_id == done.id)
        .order_by(BehaviorInsight.id)
    ).all()
    return BehaviorAnalysisOut(
        state="ready",
        summary=done.output["result"]["summary"],
        insights=[
            InsightOut(
                kind=r.kind,
                severity=r.severity,
                summary=r.summary,
                suggestion=r.suggestion,
                evidence=r.evidence,
            )
            for r in rows
        ],
        **common,
    )


def _prediction_out(p: ScorePrediction) -> PredictionOut:
    return PredictionOut(
        low=p.predicted_low,
        high=p.predicted_high,
        reason=p.reason,
        created_at=p.created_at,
        actual_percent=p.actual_percent,
    )


def mastery_analysis(db: Session, user_id: int, course_id: int) -> MasteryOut:
    done, flags = _latest(db, user_id, course_id, "mastery")
    if done is None:
        return MasteryOut(state="none", **flags)
    common = {"generated_at": done.finished_at, "model": done.model, **flags}
    if (done.output or {}).get("insufficient_data"):
        return MasteryOut(state="insufficient_data", **common)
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
