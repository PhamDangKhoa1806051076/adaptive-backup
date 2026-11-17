"""Dịch vụ phân tích hành vi và dự báo năng lực cho một môn học."""

from collections import defaultdict
from datetime import UTC, datetime

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models.activity import Attempt
from app.models.content import Skill, Subject
from app.models.learning import LearningEvent, Lesson, LessonProgress, SkillPrerequisite
from app.models.mastery import SkillMastery
from app.models.path import Recommendation, SkillReview
from app.modules.analytics import alerts, metrics, segments
from app.modules.analytics.schemas import (
    BehaviorAlertOut,
    BehaviorMetricsOut,
    DailyActivityOut,
    LearnerSegmentOut,
    LessonStatusLiteral,
    MasteryTrajectoryPointOut,
    ReadinessForecastOut,
    SkillAnalyticsDetailOut,
    SubjectAnalyticsOut,
)
from app.modules.bkt import engine
from app.modules.path import policy
from app.modules.path.service import policy_config

TRAJECTORY_LIMIT = 60


class SubjectNotFoundError(Exception):
    """Subject does not exist."""


def get_subject_analytics(
    db: Session,
    user_id: int,
    subject_id: int,
    now: datetime | None = None,
) -> SubjectAnalyticsOut:
    now = now or datetime.now(UTC)
    if db.get(Subject, subject_id) is None:
        raise SubjectNotFoundError("Không tìm thấy môn học")

    # 1. Kỹ năng + năng lực BKT
    skill_rows = db.execute(
        select(Skill, SkillMastery)
        .outerjoin(
            SkillMastery,
            (SkillMastery.skill_id == Skill.id) & (SkillMastery.user_id == user_id),
        )
        .where(Skill.subject_id == subject_id)
        .order_by(Skill.id)
    ).all()
    skill_ids = [skill.id for skill, _ in skill_rows]
    skill_name_by_id = {skill.id: skill.name for skill, _ in skill_rows}

    if not skill_ids:
        empty_metrics = metrics.compute_behavior_metrics(
            attempts=(),
            lessons=(),
            video_events={},
            recommendation_sets_total=0,
            recommendation_sets_accepted=0,
            now=now,
        )
        empty_seg = segments.classify_segment(empty_metrics, ())
        empty_readiness = metrics.compute_readiness_forecast((), (), ())
        return SubjectAnalyticsOut(
            subject_id=subject_id,
            metrics=BehaviorMetricsOut(
                **{
                    **empty_metrics.__dict__,
                    "daily_activity": [
                        DailyActivityOut(**d.__dict__) for d in empty_metrics.daily_activity
                    ],
                }
            ),
            segment=LearnerSegmentOut(**empty_seg.__dict__),
            alerts=[],
            readiness=ReadinessForecastOut(**empty_readiness.__dict__),
            skills=[],
            trajectory=[],
        )

    # 2. Tiên quyết
    prereqs: dict[int, list[int]] = defaultdict(list)
    for row in db.scalars(
        select(SkillPrerequisite)
        .where(SkillPrerequisite.skill_id.in_(skill_ids))
        .order_by(SkillPrerequisite.prerequisite_id)
    ):
        prereqs[row.skill_id].append(row.prerequisite_id)

    # 3. Bài giảng + tiến độ xem bài
    lesson_rows = db.execute(
        select(
            Lesson.id,
            Lesson.skill_id,
            Lesson.position,
            LessonProgress.watched_sec,
            LessonProgress.first_opened_at,
            LessonProgress.completed_at,
        )
        .outerjoin(
            LessonProgress,
            (LessonProgress.lesson_id == Lesson.id) & (LessonProgress.user_id == user_id),
        )
        .where(Lesson.skill_id.in_(skill_ids), Lesson.is_active.is_(True))
        .order_by(Lesson.skill_id, Lesson.position, Lesson.id)
    ).all()

    first_lesson_by_skill: dict[int, tuple[int, bool, bool]] = {}
    lesson_samples: list[metrics.LessonSample] = []
    lesson_ids: list[int] = []
    for lid, sid, _pos, watched_sec, first_opened_at, completed_at in lesson_rows:
        lesson_ids.append(lid)
        first_lesson_by_skill.setdefault(
            sid,
            (lid, first_opened_at is not None, completed_at is not None),
        )
        lesson_samples.append(
            metrics.LessonSample(
                lesson_id=lid,
                skill_id=sid,
                watched_sec=watched_sec or 0,
                first_opened_at=first_opened_at,
                completed_at=completed_at,
            )
        )

    # 4. Sự kiện video (play, pause, seek)
    video_events: dict[str, int] = {}
    if lesson_ids:
        for ev_type, cnt in db.execute(
            select(LearningEvent.type, func.count(LearningEvent.id))
            .where(
                LearningEvent.user_id == user_id,
                LearningEvent.lesson_id.in_(lesson_ids),
            )
            .group_by(LearningEvent.type)
        ):
            video_events[str(ev_type.value if hasattr(ev_type, "value") else ev_type)] = int(cnt)

    # 5. Lịch ôn tập (SkillReview)
    review_by_skill: dict[int, SkillReview] = {
        r.skill_id: r
        for r in db.scalars(
            select(SkillReview).where(
                SkillReview.user_id == user_id,
                SkillReview.skill_id.in_(skill_ids),
            )
        )
    }

    # 6. Lượt trả lời trong môn (sắp từ cũ đến mới)
    attempt_rows = db.execute(
        select(
            Attempt.id,
            Attempt.skill_id,
            Attempt.selected_option_id,
            Attempt.is_correct,
            Attempt.time_spent_ms,
            Attempt.p_mastery_before,
            Attempt.p_mastery_after,
            Attempt.predicted_correct,
            Attempt.answered_at,
        )
        .where(Attempt.user_id == user_id, Attempt.skill_id.in_(skill_ids))
        .order_by(Attempt.answered_at.asc(), Attempt.id.asc())
    ).all()

    attempt_samples: list[metrics.AttemptSample] = []
    time_by_skill: dict[int, list[int]] = defaultdict(list)
    for row in attempt_rows:
        attempt_samples.append(
            metrics.AttemptSample(
                skill_id=row.skill_id,
                is_correct=row.is_correct,
                is_skipped=row.selected_option_id is None,
                time_spent_ms=row.time_spent_ms,
                answered_at=row.answered_at,
            )
        )
        time_by_skill[row.skill_id].append(row.time_spent_ms)

    # 7. Thống kê bộ gợi ý AI đã nhận vs đã làm theo
    rec_sets_total, rec_sets_accepted = db.execute(
        select(
            func.count(func.distinct(Recommendation.created_at)),
            func.count(
                func.distinct(
                    case(
                        (Recommendation.accepted_at.is_not(None), Recommendation.created_at),
                        else_=None,
                    )
                )
            ),
        ).where(
            Recommendation.user_id == user_id,
            Recommendation.subject_id == subject_id,
        )
    ).one()

    # Xây dựng SkillState cho policy & alerts
    skill_states: list[policy.SkillState] = []
    for skill, mastery in skill_rows:
        lid, opened, completed = first_lesson_by_skill.get(skill.id, (None, False, False))
        rev = review_by_skill.get(skill.id)
        skill_states.append(
            policy.SkillState(
                skill_id=skill.id,
                name=skill.name,
                prerequisite_ids=tuple(prereqs.get(skill.id, ())),
                p=mastery.p_mastery if mastery is not None else skill.p_init,
                attempts=mastery.attempts_count if mastery is not None else 0,
                correct=mastery.correct_count if mastery is not None else 0,
                lesson_id=lid,
                lesson_opened=opened,
                lesson_completed=completed,
                due_at=rev.due_at if rev is not None else None,
            )
        )

    state_by_id = {s.skill_id: s for s in skill_states}
    depths = policy.skill_depths(state_by_id)
    cfg = policy_config()

    behavior = metrics.compute_behavior_metrics(
        attempts=attempt_samples,
        lessons=lesson_samples,
        video_events=video_events,
        recommendation_sets_total=int(rec_sets_total or 0),
        recommendation_sets_accepted=int(rec_sets_accepted or 0),
        now=now,
    )
    segment = segments.classify_segment(behavior, skill_states, cfg)
    alert_items = alerts.detect_alerts(skill_states, behavior, now, cfg)

    skills_out: list[SkillAnalyticsDetailOut] = []
    p_list: list[float] = []
    pred_list: list[float] = []
    status_list: list[engine.MasteryStatus] = []

    for skill, _mastery in skill_rows:
        st = state_by_id[skill.id]
        p_val = st.p
        attempts_cnt = st.attempts
        correct_cnt = st.correct
        pred_val = engine.predict_correct(p_val, skill.p_guess, skill.p_slip)
        m_status = engine.status(p_val, attempts_cnt)

        p_list.append(p_val)
        pred_list.append(pred_val)
        status_list.append(m_status)

        is_unlocked = all(
            state_by_id[pid].mastered for pid in st.prerequisite_ids if pid in state_by_id
        )
        skill_times = time_by_skill.get(skill.id, [])
        avg_skill_time = round(sum(skill_times) / len(skill_times)) if skill_times else 0

        if st.lesson_completed:
            l_status: LessonStatusLiteral = "completed"
        elif st.lesson_opened:
            l_status = "in_progress"
        else:
            l_status = "not_started"

        rev = review_by_skill.get(skill.id)
        skills_out.append(
            SkillAnalyticsDetailOut(
                skill_id=skill.id,
                skill_code=skill.code,
                skill_name=skill.name,
                description=skill.description,
                depth=depths.get(skill.id, 0),
                prerequisite_ids=list(st.prerequisite_ids),
                is_unlocked=is_unlocked,
                status=m_status,
                p_mastery=p_val,
                predicted_correct=pred_val,
                p_init=skill.p_init,
                p_learn=skill.p_learn,
                p_guess=skill.p_guess,
                p_slip=skill.p_slip,
                attempts_count=attempts_cnt,
                correct_count=correct_cnt,
                avg_time_spent_ms=avg_skill_time,
                lesson_id=st.lesson_id,
                lesson_status=l_status,
                review_due_at=rev.due_at if rev is not None else None,
                review_interval_days=rev.interval_days if rev is not None else None,
                review_reps=rev.reps if rev is not None else None,
            )
        )

    readiness = metrics.compute_readiness_forecast(p_list, pred_list, status_list)

    # Đường cong học tập (lấy tối đa TRAJECTORY_LIMIT lượt gần nhất có p_mastery_after)
    valid_attempts = [
        r for r in attempt_rows if r.p_mastery_before is not None and r.p_mastery_after is not None
    ]
    recent_attempts = valid_attempts[-TRAJECTORY_LIMIT:]
    start_idx = len(valid_attempts) - len(recent_attempts) + 1
    trajectory_out = [
        MasteryTrajectoryPointOut(
            attempt_index=start_idx + idx,
            answered_at=r.answered_at,
            skill_id=r.skill_id,
            skill_name=skill_name_by_id.get(r.skill_id, "Kỹ năng"),
            is_correct=r.is_correct,
            time_spent_ms=r.time_spent_ms,
            p_mastery_before=float(r.p_mastery_before),
            p_mastery_after=float(r.p_mastery_after),
            predicted_correct=float(
                r.predicted_correct if r.predicted_correct is not None else r.p_mastery_before
            ),
        )
        for idx, r in enumerate(recent_attempts)
    ]

    return SubjectAnalyticsOut(
        subject_id=subject_id,
        metrics=BehaviorMetricsOut(
            total_study_time_sec=behavior.total_study_time_sec,
            practice_time_sec=behavior.practice_time_sec,
            video_watch_time_sec=behavior.video_watch_time_sec,
            total_attempts=behavior.total_attempts,
            total_correct=behavior.total_correct,
            overall_accuracy=behavior.overall_accuracy,
            avg_time_spent_ms=behavior.avg_time_spent_ms,
            rapid_guess_count=behavior.rapid_guess_count,
            rapid_guess_rate=behavior.rapid_guess_rate,
            skip_count=behavior.skip_count,
            skip_rate=behavior.skip_rate,
            lessons_opened_count=behavior.lessons_opened_count,
            lessons_completed_count=behavior.lessons_completed_count,
            total_lessons_count=behavior.total_lessons_count,
            lesson_completion_rate=behavior.lesson_completion_rate,
            theory_first_rate=behavior.theory_first_rate,
            recommendation_acceptance_rate=behavior.recommendation_acceptance_rate,
            active_days_count=behavior.active_days_count,
            current_streak_days=behavior.current_streak_days,
            video_play_count=behavior.video_play_count,
            video_pause_count=behavior.video_pause_count,
            video_seek_count=behavior.video_seek_count,
            daily_activity=[
                DailyActivityOut(
                    date=d.date,
                    attempts_count=d.attempts_count,
                    correct_count=d.correct_count,
                    study_time_sec=d.study_time_sec,
                    lessons_completed=d.lessons_completed,
                )
                for d in behavior.daily_activity
            ],
        ),
        segment=LearnerSegmentOut(
            code=segment.code,
            label=segment.label,
            summary=segment.summary,
            advice=segment.advice,
        ),
        alerts=[
            BehaviorAlertOut(
                code=a.code,
                severity=a.severity,
                title=a.title,
                message=a.message,
                skill_id=a.skill_id,
                lesson_id=a.lesson_id,
                action=a.action,
            )
            for a in alert_items
        ],
        readiness=ReadinessForecastOut(
            readiness_score=readiness.readiness_score,
            readiness_level=readiness.readiness_level,
            estimated_accuracy=readiness.estimated_accuracy,
            mastered_skills=readiness.mastered_skills,
            learning_skills=readiness.learning_skills,
            not_started_skills=readiness.not_started_skills,
            total_skills=readiness.total_skills,
        ),
        skills=skills_out,
        trajectory=trajectory_out,
    )
