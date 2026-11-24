"""Đọc kết quả AI cho màn hình."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.ai import AiRun, BehaviorInsight
from app.modules.ai.schemas import BehaviorAnalysisOut, InsightOut

DONE = ("ok", "fixed")
PENDING = ("queued", "running")


def behavior_analysis(db: Session, user_id: int, course_id: int) -> BehaviorAnalysisOut:
    runs = select(AiRun).where(
        AiRun.user_id == user_id, AiRun.course_id == course_id, AiRun.task == "behavior"
    )
    pending = db.scalar(runs.where(AiRun.status.in_(PENDING)).limit(1)) is not None
    last = db.scalar(runs.where(AiRun.status.in_((*DONE, "failed"))).order_by(AiRun.id.desc()))
    done = db.scalar(runs.where(AiRun.status.in_(DONE)).order_by(AiRun.id.desc()))
    last_failed = last is not None and last.status == "failed"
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
