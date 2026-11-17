"""Lộ trình học: đọc, ghi lịch ôn và gợi ý vào database; luật nằm ở review.py và policy.py."""

import random
from collections import defaultdict
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import Attempt, PracticeSession, PracticeSessionQuestion
from app.models.content import Question, Skill, Subject
from app.models.learning import Lesson, LessonProgress, SkillPrerequisite
from app.models.mastery import SkillMastery
from app.models.path import ReasonCode, Recommendation, SkillReview
from app.models.user import User
from app.modules.analytics import flags as analytics_flags
from app.modules.analytics import service as analytics_service
from app.modules.path import policy, review, selection
from app.modules.path.schemas import RecommendationAcceptOut, RecommendationOut

# Số lượt trả lời gần nhất dùng để tìm kỹ năng đang luyện và độ dài chuỗi
RECENT_ATTEMPTS_LIMIT = 50


class PathError(Exception):
    """Base error for learning path operations."""


class NotFoundError(PathError):
    """Subject or recommendation does not exist (or belongs to another user)."""


def policy_config() -> policy.PolicyConfig:
    return policy.PolicyConfig(
        stuck_min_attempts=settings.PATH_STUCK_MIN_ATTEMPTS,
        stuck_max_p=settings.PATH_STUCK_MAX_P,
        skip_lesson_min_attempts=settings.PATH_SKIP_LESSON_MIN_ATTEMPTS,
        skip_lesson_min_wrong=settings.PATH_SKIP_LESSON_MIN_WRONG,
        max_streak=settings.PATH_MAX_STREAK,
        overdue_grace_days=settings.OVERDUE_GRACE_DAYS,
        overdue_block_count=settings.OVERDUE_BLOCK_COUNT,
    )


def selection_config() -> selection.SelectionConfig:
    return selection.SelectionConfig(
        review_every=settings.ADAPTIVE_REVIEW_EVERY,
        easy_below=settings.ADAPTIVE_EASY_BELOW,
        medium_below=settings.ADAPTIVE_MEDIUM_BELOW,
    )


# --- Lịch ôn ---


def update_review(
    db: Session,
    user_id: int,
    skill_id: int,
    p_after: float,
    is_correct: bool,
    now: datetime,
) -> None:
    """Apply one answer to the learner's review schedule for a skill.

    Runs inside the caller's transaction: only flushes, never commits. No extra lock is
    taken because the caller has already locked the matching skill_mastery row
    (bkt_service.apply_attempt), which serialises answers on the same user and skill.
    """
    row = db.scalar(
        select(SkillReview).where(SkillReview.user_id == user_id, SkillReview.skill_id == skill_id)
    )
    state = (
        review.ReviewState(
            interval_days=row.interval_days,
            due_at=row.due_at,
            reps=row.reps,
            last_reviewed_at=row.last_reviewed_at,
        )
        if row is not None
        else None
    )

    new_state = review.next_review(state, p_after, is_correct, now)

    if new_state is None:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(
            SkillReview(
                user_id=user_id,
                skill_id=skill_id,
                interval_days=new_state.interval_days,
                due_at=new_state.due_at,
                reps=new_state.reps,
                last_reviewed_at=new_state.last_reviewed_at,
            )
        )
    elif new_state != state:
        row.interval_days = new_state.interval_days
        row.due_at = new_state.due_at
        row.reps = new_state.reps
        row.last_reviewed_at = new_state.last_reviewed_at
    db.flush()


# --- Trạng thái người học ---


def load_learner_state(db: Session, user_id: int, subject_id: int) -> policy.LearnerState:
    """Read everything the path policy needs with a fixed number of queries (no N+1)."""
    # 1. Kỹ năng của môn, nối ngoài năng lực BKT của người học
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
    if not skill_ids:
        return policy.LearnerState(skills=(), open_session=None, recent_skill_ids=())

    # 2. Tiên quyết trực tiếp
    prereqs: dict[int, list[int]] = defaultdict(list)
    for row in db.scalars(
        select(SkillPrerequisite)
        .where(SkillPrerequisite.skill_id.in_(skill_ids))
        .order_by(SkillPrerequisite.prerequisite_id)
    ):
        prereqs[row.skill_id].append(row.prerequisite_id)

    # 3. Bài đang dùng có position nhỏ nhất của mỗi kỹ năng, nối ngoài tiến độ của người học
    first_lesson: dict[int, tuple[int, bool, bool]] = {}
    for lesson_id, skill_id, progress_id, completed_at in db.execute(
        select(Lesson.id, Lesson.skill_id, LessonProgress.id, LessonProgress.completed_at)
        .outerjoin(
            LessonProgress,
            (LessonProgress.lesson_id == Lesson.id) & (LessonProgress.user_id == user_id),
        )
        .where(Lesson.skill_id.in_(skill_ids), Lesson.is_active.is_(True))
        .order_by(Lesson.skill_id, Lesson.position, Lesson.id)
    ):
        first_lesson.setdefault(
            skill_id, (lesson_id, progress_id is not None, completed_at is not None)
        )

    # 4. Lịch ôn
    due_at = dict(
        db.execute(
            select(SkillReview.skill_id, SkillReview.due_at).where(
                SkillReview.user_id == user_id, SkillReview.skill_id.in_(skill_ids)
            )
        ).all()
    )

    # 5. Phiên đang mở trong môn và số câu đã trả lời
    answered = (
        select(func.count(Attempt.id))
        .where(Attempt.session_id == PracticeSession.id)
        .scalar_subquery()
    )
    open_row = db.execute(
        select(PracticeSession.id, PracticeSession.total, answered).where(
            PracticeSession.user_id == user_id,
            PracticeSession.subject_id == subject_id,
            PracticeSession.finished_at.is_(None),
        )
    ).first()
    open_session = (
        policy.OpenSession(id=open_row[0], answered=open_row[2], total=open_row[1])
        if open_row is not None
        else None
    )

    # 6. Các lượt trả lời gần nhất trong môn, mới trước: kỹ năng đang luyện và cờ làm quá nhanh
    recent = analytics_service.recent_rapid_flags(db, user_id, subject_id, RECENT_ATTEMPTS_LIMIT)
    rushing = analytics_flags.rushing_skill_ids(recent, analytics_service.behavior_config())

    skills = []
    for skill, mastery in skill_rows:
        lesson_id, opened, completed = first_lesson.get(skill.id, (None, False, False))
        skills.append(
            policy.SkillState(
                skill_id=skill.id,
                name=skill.name,
                prerequisite_ids=tuple(prereqs.get(skill.id, ())),
                p=mastery.p_mastery if mastery is not None else skill.p_init,
                attempts=mastery.attempts_count if mastery is not None else 0,
                correct=mastery.correct_count if mastery is not None else 0,
                lesson_id=lesson_id,
                lesson_opened=opened,
                lesson_completed=completed,
                due_at=due_at.get(skill.id),
            )
        )
    return policy.LearnerState(
        skills=tuple(skills),
        open_session=open_session,
        recent_skill_ids=tuple(skill_id for skill_id, _ in recent),
        rushing_skill_ids=rushing,
    )


# --- Câu lý do ---


def _percent(p: float) -> int:
    """Phần trăm làm tròn; chưa đúng bằng 1 thì tối đa 99 để không hiện 100% sai."""
    value = round(p * 100)
    return min(value, 99) if p < 1 else 100


def _message(
    suggestion: policy.Suggestion,
    rank: int,
    state: policy.LearnerState,
    skills: dict[int, policy.SkillState],
    cfg: policy.PolicyConfig,
) -> str:
    reason = suggestion.reason
    if reason == ReasonCode.RESUME:
        session = state.open_session
        answered, total = (session.answered, session.total) if session else (0, 0)
        return f"Bạn còn phiên luyện tập dở, đã làm {answered}/{total} câu."

    skill = skills[suggestion.skill_id]
    name, p = skill.name, _percent(skill.p)
    if reason == ReasonCode.STUCK:
        if suggestion.action == "lesson":
            if policy.skipped_lesson(skill, cfg):
                return (
                    f"Bạn đã sai {skill.wrong}/{skill.attempts} câu {name} mà chưa mở bài giảng. "
                    "Xem bài trước nhé."
                )
            return (
                f"Bạn đã làm {skill.attempts} câu {name} nhưng năng lực mới {p}%. "
                "Xem lại bài giảng trước khi luyện tiếp."
            )
        # Luyện tiên quyết: suggestion.skill_id là kỹ năng nền, kỹ năng bị kẹt là kỹ năng đang luyện
        stuck_id, _ = policy.current_skill_and_streak(state.recent_skill_ids, skills)
        stuck = skills[stuck_id] if stuck_id is not None else skill
        return (
            f"{stuck.name} chưa tiến bộ sau {stuck.attempts} câu. "
            f"Củng cố kỹ năng nền {name} ({p}%) trước."
        )
    if reason == ReasonCode.RUSHING:
        return f"Nhiều câu {name} trả lời quá nhanh. Xem lại bài giảng trước khi luyện tiếp."
    if reason == ReasonCode.REVIEW_FIRST:
        return f"Nhiều kỹ năng đã quá hạn ôn. Ôn {name} trước khi học bài mới."
    if reason == ReasonCode.REVIEW_DUE:
        return f"Đến hạn ôn {name}. Ôn đúng lúc giúp bạn không quên."
    if reason == ReasonCode.CONTINUE:
        return f"Tiếp tục {name}, năng lực hiện tại {p}%."
    if reason == ReasonCode.NEW_LESSON:
        return f"Bắt đầu với bài giảng {name}, kỹ năng bạn chưa học."
    if reason == ReasonCode.WEAKEST:
        if rank == 0:
            return f"{name} đang là kỹ năng yếu nhất ({p}%). Luyện thêm kỹ năng này."
        return f"{name} còn yếu ({p}%). Luyện thêm kỹ năng này."
    return f"Bạn đã thành thạo tất cả kỹ năng. Ôn sớm {name} để giữ vững."


# --- Gợi ý ---


def _same_set(rows: list[Recommendation], suggestions: list[policy.Suggestion]) -> bool:
    """Bộ gợi ý mới giống hệt lần ghi gần nhất (theo từng rank) và chưa mục nào được accept."""
    return len(rows) == len(suggestions) and all(
        row.rank == rank
        and row.reason_code == s.reason
        and row.skill_id == s.skill_id
        and row.lesson_id == s.lesson_id
        and row.accepted_at is None
        for rank, (row, s) in enumerate(zip(rows, suggestions, strict=True))
    )


def get_recommendations(
    db: Session,
    user_id: int,
    subject_id: int,
    now: datetime | None = None,
) -> list[RecommendationOut]:
    """Compute what the learner should do next in a subject and log what was shown.

    The log is written only when the suggestions differ from the latest logged set (or
    one of those was accepted), so reloading the home page does not add rows.
    """
    now = now or datetime.now(UTC)
    if db.get(Subject, subject_id) is None:
        raise NotFoundError("Không tìm thấy môn học")

    # Khoá dòng người dùng để hai request đồng thời (hai tab, StrictMode) không cùng ghi một bộ
    db.execute(select(User.id).where(User.id == user_id).with_for_update())

    cfg = policy_config()
    state = load_learner_state(db, user_id, subject_id)
    suggestions = policy.recommend(state, now, cfg)
    skills = {s.skill_id: s for s in state.skills}

    latest = db.scalar(
        select(Recommendation)
        .where(Recommendation.user_id == user_id, Recommendation.subject_id == subject_id)
        .order_by(Recommendation.id.desc())
        .limit(1)
    )
    rows: list[Recommendation] = []
    if latest is not None:
        rows = list(
            db.scalars(
                select(Recommendation)
                .where(
                    Recommendation.user_id == user_id,
                    Recommendation.subject_id == subject_id,
                    Recommendation.created_at == latest.created_at,
                )
                .order_by(Recommendation.rank)
            )
        )

    if suggestions and not _same_set(rows, suggestions):
        rows = [
            Recommendation(
                user_id=user_id,
                subject_id=subject_id,
                skill_id=s.skill_id,
                lesson_id=s.lesson_id,
                reason_code=s.reason,
                rank=rank,
                p_mastery=skills[s.skill_id].p if s.skill_id is not None else None,
                created_at=now,
            )
            for rank, s in enumerate(suggestions)
        ]
        db.add_all(rows)
        db.flush()
    # Lấy id trước commit: sau commit object bị expire, đọc lại tốn thêm một truy vấn mỗi dòng
    row_ids = [row.id for row in rows]
    db.commit()

    if not suggestions:
        return []
    return [
        RecommendationOut(
            id=row_id,
            rank=rank,
            reason_code=s.reason,
            action=s.action,
            skill_id=s.skill_id,
            skill_name=skills[s.skill_id].name if s.skill_id is not None else None,
            lesson_id=s.lesson_id,
            session_id=s.session_id,
            p_mastery=skills[s.skill_id].p if s.skill_id is not None else None,
            message=_message(s, rank, state, skills, cfg),
        )
        for rank, (row_id, s) in enumerate(zip(row_ids, suggestions, strict=True))
    ]


def accept_recommendation(
    db: Session,
    user_id: int,
    recommendation_id: int,
    now: datetime | None = None,
) -> RecommendationAcceptOut:
    """Mark a suggestion as followed. Idempotent: the first acceptance time is kept."""
    row = db.scalar(
        select(Recommendation)
        .where(Recommendation.id == recommendation_id, Recommendation.user_id == user_id)
        .with_for_update()
    )
    if row is None:
        raise NotFoundError("Không tìm thấy gợi ý")
    if row.accepted_at is None:
        row.accepted_at = now or datetime.now(UTC)
    result = RecommendationAcceptOut(id=row.id, accepted_at=row.accepted_at)
    db.commit()
    return result


# --- Phiên luyện thông minh ---


def plan_adaptive_session(
    db: Session,
    user_id: int,
    subject_id: int,
    size: int,
    now: datetime,
    rng: random.Random | None = None,
) -> list[int]:
    """Choose question ids, in serving order, for an adaptive practice session.

    Main skill = the first suggestion that is not RESUME (a lesson suggestion counts as its
    skill). Fallback skills = unlocked, not yet mastered, weakest first (rule 5); then
    mastered skills that are not due, lowest p first (rule 6), so a learner who has mastered
    most skills still gets a full session. Review skills = due for review, most overdue first.
    Read-only: the caller creates the session.
    """
    state = load_learner_state(db, user_id, subject_id)
    skills = {s.skill_id: s for s in state.skills}

    suggestions = policy.recommend(state, now, policy_config())
    main = next(
        (s.skill_id for s in suggestions if s.reason != ReasonCode.RESUME and s.skill_id),
        None,
    )
    due = sorted(
        (s for s in state.skills if s.due_at is not None and s.due_at <= now),
        key=lambda s: (s.due_at, s.skill_id),
    )
    due_ids = {s.skill_id for s in due}
    weakest = [s.skill_id for s in policy.unlocked_weakest_first(skills)]
    # Kỹ năng đến hạn để dành cho ô ôn, không đưa vào dự phòng
    early = [
        s.skill_id
        for s in sorted(state.skills, key=lambda s: (s.p, s.skill_id))
        if s.mastered and s.skill_id not in due_ids
    ]
    fallback = [skill_id for skill_id in weakest + early if skill_id != main]
    main_skills = ([main] if main is not None else []) + fallback
    review_skills = [s.skill_id for s in due if s.skill_id != main]

    rows = db.execute(
        select(
            Question.id, Question.skill_id, Question.passage_id, Question.code, Question.difficulty
        )
        .join(Skill, Skill.id == Question.skill_id)
        .where(Skill.subject_id == subject_id, Question.is_active.is_(True))
    ).all()
    if not rows:
        return []
    question_ids = [r.id for r in rows]

    last_attempted = dict(
        db.execute(
            select(Attempt.question_id, func.max(Attempt.answered_at))
            .where(Attempt.user_id == user_id, Attempt.question_id.in_(question_ids))
            .group_by(Attempt.question_id)
        ).all()
    )

    # Phiên gần nhất của người học trong môn, kể cả phiên đang mở sắp bị đóng
    previous_session_id = db.scalar(
        select(PracticeSession.id)
        .where(PracticeSession.user_id == user_id, PracticeSession.subject_id == subject_id)
        .order_by(PracticeSession.started_at.desc(), PracticeSession.id.desc())
        .limit(1)
    )
    previous_ids: set[int] = set()
    if previous_session_id is not None:
        previous_ids = set(
            db.scalars(
                select(PracticeSessionQuestion.question_id).where(
                    PracticeSessionQuestion.session_id == previous_session_id
                )
            )
        )

    questions = [
        selection.QuestionInfo(
            id=r.id,
            skill_id=r.skill_id,
            passage_id=r.passage_id,
            code=r.code,
            difficulty=r.difficulty,
            last_attempted_at=last_attempted.get(r.id),
            in_previous_session=r.id in previous_ids,
        )
        for r in rows
    ]
    return selection.select_questions(
        questions,
        main_skills=main_skills,
        review_skills=review_skills,
        p_by_skill={s.skill_id: s.p for s in state.skills},
        size=size,
        rng=rng or random.Random(),
        cfg=selection_config(),
    )
