import random
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Literal, Protocol

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.activity import Attempt, PracticeMode, PracticeSession, PracticeSessionQuestion
from app.models.content import Question, QuestionOption, Skill, Subject, Unit
from app.modules.analytics import flags as analytics_flags
from app.modules.analytics import service as analytics_service
from app.modules.bkt import service as bkt_service
from app.modules.path import service as path_service
from app.modules.practice.schemas import (
    OptionFeedbackOut,
    PassageOut,
    PracticeOptionOut,
    PracticeQuestionOut,
    PracticeSessionCreateIn,
    PracticeSessionDetailOut,
    PracticeSessionFinishOut,
    PracticeSessionOut,
    PracticeSessionStartOut,
    PracticeSessionSummaryOut,
    QuestionFeedbackOut,
    SkillResultOut,
    SubmitAnswerIn,
    SubmitAnswerOut,
)

# Bù trễ mạng khi nộp câu cuối của bài thi thử sát giờ
MOCK_GRACE_SECONDS = 30


class PracticeError(Exception):
    """Base error for practice domain operations."""


class NotFoundError(PracticeError):
    """Requested subject or session does not exist (or belongs to another user)."""


class ConflictError(PracticeError):
    """Operation conflicts with the current state of the session or attempt."""


class BadRequestError(PracticeError):
    """Request references invalid skills, questions or options."""


@dataclass
class _Tally:
    total: int = 0
    answered: int = 0
    skipped: int = 0
    correct: int = 0
    time_spent: list[int] = field(default_factory=list)

    @property
    def unanswered(self) -> int:
        return self.total - self.answered - self.skipped

    def rates(self) -> tuple[float, float]:
        """Return (score 0–100 over all served questions, accuracy 0–1 over answered ones)."""
        score = round(self.correct / self.total * 100, 2) if self.total else 0.0
        accuracy = round(self.correct / self.answered, 4) if self.answered else 0.0
        return score, accuracy

    def counts(self) -> dict[str, int | float]:
        score, accuracy = self.rates()
        return {
            "total": self.total,
            "answered": self.answered,
            "skipped": self.skipped,
            "unanswered": self.unanswered,
            "correct": self.correct,
            "score": score,
            "accuracy": accuracy,
        }


@dataclass
class _ComputedResult:
    """Aggregated overall and per-skill results for a practice session."""

    overall: _Tally
    by_skill: list[SkillResultOut]

    def to_finish_out(self, session: PracticeSession) -> PracticeSessionFinishOut:
        assert session.finished_at is not None
        return PracticeSessionFinishOut(
            session_id=session.id,
            subject_id=session.subject_id,
            started_at=session.started_at,
            finished_at=session.finished_at,
            by_skill=self.by_skill,
            **self.overall.counts(),
        )


def _to_question_out(question: Question) -> PracticeQuestionOut:
    """Serialize a question for practice without leaking answers or explanations."""
    return PracticeQuestionOut(
        id=question.id,
        code=question.code,
        skill_id=question.skill_id,
        skill_code=question.skill.code,
        skill_name=question.skill.name,
        type=question.type,
        content=question.content,
        passage=PassageOut.model_validate(question.passage) if question.passage else None,
        difficulty=question.difficulty,
        options=[PracticeOptionOut.model_validate(opt) for opt in question.options],
    )


def _build_question_feedback(question: Question) -> QuestionFeedbackOut:
    """Build answer-key feedback for a resolved question."""
    correct_option = next((opt for opt in question.options if opt.is_correct), None)
    if correct_option is None:
        raise BadRequestError("Câu hỏi chưa được cấu hình đáp án đúng")
    return QuestionFeedbackOut(
        question_id=question.id,
        correct_option_id=correct_option.id,
        correct_option_label=correct_option.label,
        explanation=question.explanation,
        options=[OptionFeedbackOut.model_validate(opt) for opt in question.options],
    )


def _to_answer_out(attempt: Attempt, feedback: QuestionFeedbackOut) -> SubmitAnswerOut:
    """Combine a persisted Attempt and its QuestionFeedbackOut into SubmitAnswerOut."""
    selected_rationale = next(
        (opt.rationale for opt in feedback.options if opt.id == attempt.selected_option_id),
        None,
    )
    return SubmitAnswerOut(
        attempt_id=attempt.id,
        session_id=attempt.session_id,
        question_id=feedback.question_id,
        selected_option_id=attempt.selected_option_id,
        is_correct=attempt.is_correct,
        correct_option_id=feedback.correct_option_id,
        correct_option_label=feedback.correct_option_label,
        explanation=feedback.explanation,
        selected_option_rationale=selected_rationale,
        options=feedback.options,
        mastery_before=attempt.p_mastery_before,
        mastery_after=attempt.p_mastery_after,
        is_rapid_guess=attempt.is_rapid_guess,
    )


class _QuestionUnitRow(Protocol):
    @property
    def id(self) -> int: ...

    @property
    def passage_id(self) -> int | None: ...

    @property
    def code(self) -> str: ...


def _sample_question_units[T: _QuestionUnitRow](candidates: Sequence[T], size: int) -> list[T]:
    """Sample up to `size` questions without splitting any shared-passage cluster."""
    units: list[list[T]] = []
    passage_groups: dict[int, list[T]] = defaultdict(list)
    for row in candidates:
        if row.passage_id is None:
            units.append([row])
        else:
            passage_groups[row.passage_id].append(row)
    for group in passage_groups.values():
        units.append(sorted(group, key=lambda r: r.code))

    random.shuffle(units)

    picked: list[T] = []
    remaining = size
    for unit in units:
        if len(unit) <= remaining:
            picked.extend(unit)
            remaining -= len(unit)
        if remaining == 0:
            break
    return picked


def _is_open_session_conflict(exc: IntegrityError) -> bool:
    """Return True if exc comes from violating uq_practice_sessions_open."""
    diag = getattr(exc.orig, "diag", None)
    constraint = getattr(diag, "constraint_name", None)
    return constraint == "uq_practice_sessions_open" or "uq_practice_sessions_open" in str(exc)


def _load_owned_session(
    db: Session,
    session_id: int,
    user_id: int,
    *,
    lock: bool = False,
) -> PracticeSession:
    """Fetch a session owned by user_id.

    A session of another user is reported as not found, so ids of other users' sessions
    cannot be probed.
    """
    stmt = select(PracticeSession).where(
        PracticeSession.id == session_id, PracticeSession.user_id == user_id
    )
    if lock:
        stmt = stmt.with_for_update()
    session = db.scalar(stmt)
    if session is None:
        raise NotFoundError("Không tìm thấy phiên luyện tập")
    return session


def _pick_practice_question_ids(db: Session, data: PracticeSessionCreateIn) -> list[int]:
    """Practice mode: random questions from the chosen skills, Part 6 clusters kept whole."""
    unique_skill_ids: list[int] | None = None
    if data.skill_ids:
        unique_skill_ids = list(dict.fromkeys(data.skill_ids))
        valid_skill_ids = set(
            db.scalars(
                select(Skill.id).where(
                    Skill.subject_id == data.subject_id,
                    Skill.id.in_(unique_skill_ids),
                )
            )
        )
        if len(valid_skill_ids) != len(unique_skill_ids):
            raise BadRequestError("Có kỹ năng không tồn tại hoặc không thuộc môn học này")

    stmt = (
        select(Question.id, Question.passage_id, Question.code)
        .join(Skill)
        .where(Skill.subject_id == data.subject_id, Question.is_active.is_(True))
    )
    if unique_skill_ids is not None:
        stmt = stmt.where(Question.skill_id.in_(unique_skill_ids))

    rows = db.execute(stmt).all()
    if not rows:
        raise BadRequestError("Chưa có câu hỏi khả dụng cho lựa chọn này")

    picked = _sample_question_units(rows, data.size)
    if not picked:
        raise BadRequestError("Kích thước phiên quá nhỏ để chứa trọn một cụm câu hỏi phù hợp")
    return [r.id for r in picked]


# Kiểm tra đầu vào: số câu mỗi kỹ năng (Part 6 lấy trọn một đoạn văn)
PLACEMENT_PER_SKILL = 2


def _pick_placement_question_ids(db: Session, subject_id: int) -> list[int]:
    """Placement: PLACEMENT_PER_SKILL câu mỗi kỹ năng, đoạn văn Part 6 giữ nguyên cụm."""
    skills = db.scalars(
        select(Skill)
        .where(Skill.subject_id == subject_id)
        .order_by(Skill.unit_id.nulls_last(), Skill.position, Skill.id)
    ).all()
    ids: list[int] = []
    for skill in skills:
        rows = db.execute(
            select(Question.id, Question.passage_id, Question.code).where(
                Question.skill_id == skill.id,
                Question.is_active.is_(True),
                Question.difficulty <= 2,
            )
        ).all()
        if not rows:
            continue
        picked = _sample_question_units(rows, PLACEMENT_PER_SKILL)
        if not picked:
            # Cụm đoạn văn dài hơn 2 câu: lấy trọn cụm nhỏ nhất
            picked = _sample_question_units(rows, 6)
        ids.extend(r.id for r in picked)
    if not ids:
        raise BadRequestError("Chưa có câu hỏi khả dụng cho kiểm tra đầu vào")
    return ids


def _predict_session(db: Session, user_id: int, questions: list[Question]) -> tuple[float, float]:
    """Số câu đúng dự đoán (tổng P(đúng) theo BKT) và độ lệch chuẩn của một đề."""
    from app.models.mastery import SkillMastery
    from app.modules.bkt import engine

    skill_ids = {q.skill_id for q in questions}
    p_by_skill = dict(
        db.execute(
            select(SkillMastery.skill_id, SkillMastery.p_mastery).where(
                SkillMastery.user_id == user_id, SkillMastery.skill_id.in_(skill_ids)
            )
        ).all()
    )
    mean = 0.0
    var = 0.0
    for q in questions:
        p = p_by_skill.get(q.skill_id, q.skill.p_init)
        pc = engine.predict_correct(p, q.skill.p_guess, q.skill.p_slip)
        mean += pc
        var += pc * (1 - pc)
    return round(mean, 2), round(var**0.5, 2)


def create_session(
    db: Session,
    user_id: int,
    data: PracticeSessionCreateIn,
    now: datetime | None = None,
) -> PracticeSessionStartOut:
    """Create a session, persist the chosen questions and return them without answers.

    practice: random questions from the chosen skills. adaptive: questions chosen by the
    learning path (main skill, review slots, target difficulty), see path_service.
    mock: random questions from every skill, timed (see PracticeSession.deadline_at).
    """
    now = now or datetime.now(UTC)
    if db.get(Subject, data.subject_id) is None:
        raise NotFoundError("Không tìm thấy môn học")

    if data.mode == PracticeMode.ADAPTIVE:
        size = data.size
        if analytics_service.should_shorten_adaptive(
            db, user_id, data.subject_id, now, closing_open=True
        ):
            # Hay bỏ dở phiên: phiên luyện thông minh kế tiếp ngắn lại
            size = min(size, analytics_service.behavior_config().abandon_short_size)
        ids = path_service.plan_adaptive_session(db, user_id, data.subject_id, size, now)
        if not ids:
            raise BadRequestError("Chưa có câu hỏi khả dụng cho lựa chọn này")
    elif data.mode == PracticeMode.PLACEMENT:
        ids = _pick_placement_question_ids(db, data.subject_id)
    elif data.mode == PracticeMode.UNIT_TEST:
        unit = db.get(Unit, data.unit_id)
        if unit is None or unit.subject_id != data.subject_id:
            raise NotFoundError("Không tìm thấy chương trong môn học này")
        unit_skill_ids = list(
            db.scalars(select(Skill.id).where(Skill.unit_id == unit.id).order_by(Skill.position))
        )
        if not unit_skill_ids:
            raise BadRequestError("Chương chưa có kỹ năng nào")
        ids = _pick_practice_question_ids(db, data.model_copy(update={"skill_ids": unit_skill_ids}))
    else:
        ids = _pick_practice_question_ids(db, data)

    loaded = list(
        db.scalars(
            select(Question)
            .where(Question.id.in_(ids))
            .options(
                joinedload(Question.skill),
                joinedload(Question.passage),
                selectinload(Question.options),
            )
        )
        .unique()
        .all()
    )
    by_id = {q.id: q for q in loaded}
    selected = [by_id[qid] for qid in ids]
    questions_out = [_to_question_out(q) for q in selected]

    open_session = db.scalar(
        select(PracticeSession)
        .where(
            PracticeSession.user_id == user_id,
            PracticeSession.subject_id == data.subject_id,
            PracticeSession.finished_at.is_(None),
        )
        .with_for_update()
    )
    if open_session is not None:
        _finalize(db, open_session)
        db.flush()

    session = PracticeSession(
        user_id=user_id,
        subject_id=data.subject_id,
        mode=data.mode,
        unit_id=data.unit_id if data.mode == PracticeMode.UNIT_TEST else None,
        total=len(selected),
    )
    if data.mode == PracticeMode.MOCK:
        session.predicted_correct, session.predicted_sd = _predict_session(db, user_id, selected)
    session.session_questions = [
        PracticeSessionQuestion(question_id=q.id, position=i)
        for i, q in enumerate(selected, start=1)
    ]
    db.add(session)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if _is_open_session_conflict(exc):
            raise ConflictError("Đang có phiên luyện tập khác được tạo đồng thời") from None
        raise
    db.refresh(session)

    return PracticeSessionStartOut(
        session=PracticeSessionOut.model_validate(session),
        questions=questions_out,
    )


def submit_answer(
    db: Session,
    user_id: int,
    session_id: int,
    data: SubmitAnswerIn,
    now: datetime | None = None,
) -> SubmitAnswerOut:
    """Record an answer for a question served in this session and return feedback.

    `now` is the time of the answer, used for answered_at and the review schedule.
    Tests and the sample-data script pass it to replay answers at a chosen time.
    """
    now = now or datetime.now(UTC)
    session = _load_owned_session(db, session_id, user_id, lock=True)
    if session.finished_at is not None:
        raise ConflictError("Phiên luyện tập đã kết thúc")
    deadline = session.deadline_at
    if deadline is not None and now > deadline + timedelta(seconds=MOCK_GRACE_SECONDS):
        raise ConflictError("Đã hết giờ làm bài thi thử")

    # Chỉ nhận câu đã phát cho phiên. Câu bị tắt sau khi phát vẫn được chấm bình thường.
    question = db.scalar(
        select(Question)
        .join(
            PracticeSessionQuestion,
            (PracticeSessionQuestion.question_id == Question.id)
            & (PracticeSessionQuestion.session_id == session.id),
        )
        .where(Question.id == data.question_id)
        .options(joinedload(Question.skill), selectinload(Question.options))
    )
    if question is None:
        raise BadRequestError("Câu hỏi không thuộc phiên luyện tập này")

    already_answered = db.scalar(
        select(Attempt.id).where(
            Attempt.session_id == session.id,
            Attempt.question_id == question.id,
        )
    )
    if already_answered is not None:
        raise ConflictError("Câu hỏi này đã được trả lời trong phiên luyện tập")

    feedback = _build_question_feedback(question)

    selected_option: QuestionOption | None = None
    if data.option_id is not None:
        selected_option = next((opt for opt in question.options if opt.id == data.option_id), None)
        if selected_option is None:
            raise BadRequestError("Phương án trả lời không thuộc câu hỏi này")

    is_correct = bool(selected_option and selected_option.is_correct)
    if is_correct:
        session.correct += 1
    rapid = analytics_flags.is_rapid_guess(
        data.time_spent_ms,
        selected_option is not None,
        analytics_service.rapid_threshold_for(db, question),
    )
    try:
        if rapid:
            # Đoán mò: lưu lượt nhưng không cập nhật năng lực và lịch ôn
            mastery = bkt_service.peek_attempt(db, user_id, question.skill)
        elif session.mode == PracticeMode.PLACEMENT:
            # Kiểm tra đầu vào: chỉ đo, không tính là đã học (p_learn = 0), chưa lập lịch ôn
            mastery = bkt_service.apply_attempt(
                db, user_id, question.skill, is_correct, learn=False
            )
        else:
            mastery = bkt_service.apply_attempt(db, user_id, question.skill, is_correct)
            # Cùng transaction với lượt trả lời và BKT: lỗi thì cả ba cùng rollback.
            path_service.update_review(
                db, user_id, question.skill_id, mastery.after, is_correct, now
            )
        attempt = Attempt(
            session_id=session.id,
            user_id=user_id,
            question_id=question.id,
            skill_id=question.skill_id,
            selected_option_id=selected_option.id if selected_option else None,
            is_correct=is_correct,
            time_spent_ms=data.time_spent_ms,
            is_rapid_guess=rapid,
            p_mastery_before=mastery.before,
            p_mastery_after=mastery.after,
            predicted_correct=mastery.predicted,
            answered_at=now,
        )
        db.add(attempt)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ConflictError("Câu hỏi này đã được trả lời trong phiên luyện tập") from None
    except Exception:
        db.rollback()
        raise

    return _to_answer_out(attempt, feedback)


def _compute_result(db: Session, session: PracticeSession) -> _ComputedResult:
    """Compute overall and per-skill counts from served questions and attempts (read-only)."""
    served = db.execute(
        select(
            Skill.id.label("skill_id"),
            Skill.code.label("skill_code"),
            Skill.name.label("skill_name"),
            Attempt.id.label("attempt_id"),
            Attempt.selected_option_id,
            Attempt.is_correct,
            Attempt.time_spent_ms,
        )
        .select_from(PracticeSessionQuestion)
        .join(Question, Question.id == PracticeSessionQuestion.question_id)
        .join(Skill, Skill.id == Question.skill_id)
        .outerjoin(
            Attempt,
            (Attempt.session_id == PracticeSessionQuestion.session_id)
            & (Attempt.question_id == PracticeSessionQuestion.question_id),
        )
        .where(PracticeSessionQuestion.session_id == session.id)
    ).all()

    overall = _Tally()
    per_skill: dict[int, _Tally] = defaultdict(_Tally)
    skill_info: dict[int, tuple[str, str]] = {}
    for row in served:
        skill_info[row.skill_id] = (row.skill_code, row.skill_name)
        for tally in (overall, per_skill[row.skill_id]):
            tally.total += 1
            if row.attempt_id is None:
                continue
            tally.time_spent.append(row.time_spent_ms)
            if row.selected_option_id is None:
                tally.skipped += 1
            else:
                tally.answered += 1
                tally.correct += int(row.is_correct)

    by_skill = [
        SkillResultOut(
            skill_id=skill_id,
            skill_code=skill_info[skill_id][0],
            skill_name=skill_info[skill_id][1],
            avg_time_spent_ms=(
                round(sum(tally.time_spent) / len(tally.time_spent), 2) if tally.time_spent else 0.0
            ),
            **tally.counts(),
        )
        for skill_id, tally in sorted(per_skill.items())
    ]
    return _ComputedResult(overall=overall, by_skill=by_skill)


def _finalize(db: Session, session: PracticeSession) -> _ComputedResult:
    """Update session total/correct/finished_at in-memory without committing."""
    result = _compute_result(db, session)
    session.total = result.overall.total
    session.correct = result.overall.correct
    if session.finished_at is None:
        session.finished_at = datetime.now(UTC)
    return result


def finish_session(
    db: Session,
    user_id: int,
    session_id: int,
) -> PracticeSessionFinishOut:
    """Finish a session (idempotent) and return the score with a per-skill breakdown.

    Every served question counts towards total: skipped or unanswered questions score zero.
    """
    session = _load_owned_session(db, session_id, user_id, lock=True)
    prev_state = (session.total, session.correct, session.finished_at)
    result = _finalize(db, session)
    if (session.total, session.correct, session.finished_at) != prev_state:
        db.commit()
        db.refresh(session)
    return result.to_finish_out(session)


def get_session(
    db: Session,
    user_id: int,
    session_id: int,
) -> PracticeSessionDetailOut:
    """Return full state of a learner's practice session without leaking open-session answers."""
    session = _load_owned_session(db, session_id, user_id)

    served_questions = list(
        db.scalars(
            select(Question)
            .join(
                PracticeSessionQuestion,
                (PracticeSessionQuestion.question_id == Question.id)
                & (PracticeSessionQuestion.session_id == session.id),
            )
            .options(
                joinedload(Question.skill),
                joinedload(Question.passage),
                selectinload(Question.options),
            )
            .order_by(PracticeSessionQuestion.position)
        )
        .unique()
        .all()
    )
    attempts = list(
        db.scalars(
            select(Attempt)
            .where(Attempt.session_id == session.id)
            .order_by(Attempt.answered_at, Attempt.id)
        )
    )

    questions_by_id = {q.id: q for q in served_questions}
    feedback_by_qid: dict[int, QuestionFeedbackOut] = {}
    answers_out: list[SubmitAnswerOut] = []
    answered_qids: set[int] = set()

    for attempt in attempts:
        answered_qids.add(attempt.question_id)
        question = questions_by_id[attempt.question_id]
        feedback = feedback_by_qid.get(question.id)
        if feedback is None:
            feedback = _build_question_feedback(question)
            feedback_by_qid[question.id] = feedback
        answers_out.append(_to_answer_out(attempt, feedback))

    result: PracticeSessionFinishOut | None = None
    unanswered_feedbacks: list[QuestionFeedbackOut] = []
    if session.finished_at is not None:
        result = _compute_result(db, session).to_finish_out(session)
        unanswered_feedbacks = [
            _build_question_feedback(q) for q in served_questions if q.id not in answered_qids
        ]

    return PracticeSessionDetailOut(
        session=PracticeSessionOut.model_validate(session),
        questions=[_to_question_out(q) for q in served_questions],
        answers=answers_out,
        result=result,
        unanswered_feedbacks=unanswered_feedbacks,
    )


def list_sessions(
    db: Session,
    user_id: int,
    *,
    subject_id: int | None = None,
    status: Literal["active", "finished"] | None = None,
    limit: int = 20,
) -> list[PracticeSessionSummaryOut]:
    """List practice sessions owned by user_id, newest first, with submitted counts."""
    stmt = (
        select(PracticeSession, func.count(Attempt.id).label("submitted"))
        .outerjoin(Attempt, Attempt.session_id == PracticeSession.id)
        .where(PracticeSession.user_id == user_id)
        .group_by(PracticeSession.id)
        .order_by(PracticeSession.started_at.desc(), PracticeSession.id.desc())
        .limit(limit)
    )
    if subject_id is not None:
        stmt = stmt.where(PracticeSession.subject_id == subject_id)
    if status == "active":
        stmt = stmt.where(PracticeSession.finished_at.is_(None))
    elif status == "finished":
        stmt = stmt.where(PracticeSession.finished_at.is_not(None))

    rows = db.execute(stmt).all()
    return [
        PracticeSessionSummaryOut(
            id=session.id,
            subject_id=session.subject_id,
            mode=session.mode,
            unit_id=session.unit_id,
            started_at=session.started_at,
            finished_at=session.finished_at,
            total=session.total,
            correct=session.correct,
            deadline_at=session.deadline_at,
            predicted_correct=session.predicted_correct,
            predicted_sd=session.predicted_sd,
            submitted=submitted,
        )
        for session, submitted in rows
    ]
