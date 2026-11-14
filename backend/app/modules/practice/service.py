from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.activity import Attempt, PracticeSession, PracticeSessionQuestion
from app.models.content import Question, QuestionOption, Skill, Subject
from app.modules.bkt import service as bkt_service
from app.modules.practice.schemas import (
    OptionFeedbackOut,
    PracticeOptionOut,
    PracticeQuestionOut,
    PracticeSessionCreateIn,
    PracticeSessionFinishOut,
    PracticeSessionOut,
    PracticeSessionStartOut,
    SkillResultOut,
    SubmitAnswerIn,
    SubmitAnswerOut,
)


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
        passage=question.passage,
        difficulty=question.difficulty,
        options=[PracticeOptionOut.model_validate(opt) for opt in question.options],
    )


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


def create_session(
    db: Session,
    user_id: int,
    data: PracticeSessionCreateIn,
) -> PracticeSessionStartOut:
    """Create a session, persist the sampled questions and return them without answers."""
    if db.get(Subject, data.subject_id) is None:
        raise NotFoundError("Không tìm thấy môn học")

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
        select(Question)
        .join(Skill)
        .where(Skill.subject_id == data.subject_id, Question.is_active.is_(True))
        .options(joinedload(Question.skill), selectinload(Question.options))
        .order_by(func.random())
        .limit(data.size)
    )
    if unique_skill_ids is not None:
        stmt = stmt.where(Question.skill_id.in_(unique_skill_ids))

    questions = list(db.scalars(stmt).unique().all())
    if not questions:
        raise BadRequestError("Chưa có câu hỏi khả dụng cho lựa chọn này")

    session = PracticeSession(user_id=user_id, subject_id=data.subject_id, total=len(questions))
    session.session_questions = [
        PracticeSessionQuestion(question_id=q.id, position=i)
        for i, q in enumerate(questions, start=1)
    ]
    db.add(session)
    db.commit()
    db.refresh(session)

    return PracticeSessionStartOut(
        session=PracticeSessionOut.model_validate(session),
        questions=[_to_question_out(q) for q in questions],
    )


def submit_answer(
    db: Session,
    user_id: int,
    session_id: int,
    data: SubmitAnswerIn,
) -> SubmitAnswerOut:
    """Record an answer for a question served in this session and return feedback."""
    session = _load_owned_session(db, session_id, user_id, lock=True)
    if session.finished_at is not None:
        raise ConflictError("Phiên luyện tập đã kết thúc")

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

    correct_option = next((opt for opt in question.options if opt.is_correct), None)
    if correct_option is None:
        raise BadRequestError("Câu hỏi chưa được cấu hình đáp án đúng")

    selected_option: QuestionOption | None = None
    if data.option_id is not None:
        selected_option = next((opt for opt in question.options if opt.id == data.option_id), None)
        if selected_option is None:
            raise BadRequestError("Phương án trả lời không thuộc câu hỏi này")

    is_correct = bool(selected_option and selected_option.is_correct)
    attempt = Attempt(
        session_id=session.id,
        user_id=user_id,
        question_id=question.id,
        skill_id=question.skill_id,
        selected_option_id=selected_option.id if selected_option else None,
        is_correct=is_correct,
        time_spent_ms=data.time_spent_ms,
    )
    db.add(attempt)
    if is_correct:
        session.correct += 1
    try:
        mastery = bkt_service.apply_attempt(db, user_id, question.skill, is_correct)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ConflictError("Câu hỏi này đã được trả lời trong phiên luyện tập") from None
    except Exception:
        db.rollback()
        raise

    return SubmitAnswerOut(
        attempt_id=attempt.id,
        session_id=session.id,
        question_id=question.id,
        selected_option_id=attempt.selected_option_id,
        is_correct=is_correct,
        correct_option_id=correct_option.id,
        correct_option_label=correct_option.label,
        explanation=question.explanation,
        selected_option_rationale=selected_option.rationale if selected_option else None,
        options=[OptionFeedbackOut.model_validate(opt) for opt in question.options],
        mastery_before=mastery.before,
        mastery_after=mastery.after,
    )


def finish_session(
    db: Session,
    user_id: int,
    session_id: int,
) -> PracticeSessionFinishOut:
    """Finish a session (idempotent) and return the score with a per-skill breakdown.

    Every served question counts towards total: skipped or unanswered questions score zero.
    """
    session = _load_owned_session(db, session_id, user_id, lock=True)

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

    changed = False
    if session.total != overall.total or session.correct != overall.correct:
        session.total, session.correct = overall.total, overall.correct
        changed = True
    if session.finished_at is None:
        session.finished_at = datetime.now(UTC)
        changed = True
    if changed:
        db.commit()
        db.refresh(session)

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

    assert session.finished_at is not None
    return PracticeSessionFinishOut(
        session_id=session.id,
        subject_id=session.subject_id,
        started_at=session.started_at,
        finished_at=session.finished_at,
        by_skill=by_skill,
        **overall.counts(),
    )
