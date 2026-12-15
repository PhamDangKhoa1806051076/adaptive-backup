"""Phiên làm bài: mở phiên, trả lời từng câu, ghi thao tác, nộp hoặc bỏ dở.

Mỗi câu trả lời là một dòng attempts (chỉ thêm). Câu trả lời nhanh hơn RAPID_GUESS_MS bị đánh
dấu đoán mò: vẫn lưu, nhưng hồ sơ người học không tính vào tỉ lệ đúng.
Mọi hàm nhận `now` để script tạo học viên mẫu ghi được dữ liệu theo ngày trong quá khứ.
"""

from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.models.activity import (
    Attempt,
    LearningEvent,
    PracticeSession,
    PracticeSessionQuestion,
)
from app.models.content import Course, Lesson, Question, QuestionOption, Skill, Unit
from app.models.user import User
from app.modules.ai.predictions import record_actual
from app.modules.ai.queue import enqueue_safely
from app.modules.content.course_config import parse_course_config
from app.modules.enrollment import ensure_learning, published_course
from app.modules.learning.service import event_time
from app.modules.plan.items import has_plan, mark_item_done, practice_item
from app.modules.practice.schemas import (
    AnswerIn,
    AnswerResultOut,
    OptionOut,
    OptionReviewOut,
    QuestionOut,
    SessionEventIn,
    SessionOut,
    SessionSummaryOut,
    StartSessionIn,
)

MAX_LESSON_EXERCISE = 20


def _now(now: datetime | None) -> datetime:
    return now or datetime.now(UTC)


def active_seconds(attempts: list[Attempt]) -> int:
    """Thời gian tập trung của phiên: tổng thời gian từng câu, mỗi câu tính tối đa 3 phút."""
    cap = settings.ATTEMPT_TIME_CAP_MS
    return sum(min(a.time_spent_ms, cap) for a in attempts) // 1000


def _log(
    db: Session,
    s: PracticeSession,
    type_: str,
    at: datetime,
    payload: dict | None = None,
    question_id: int | None = None,
) -> None:
    db.add(
        LearningEvent(
            user_id=s.user_id,
            course_id=s.course_id,
            type=type_,
            session_id=s.id,
            question_id=question_id,
            payload=payload or {},
            created_at=at,
        )
    )


# --- Đóng phiên ------------------------------------------------------------------------------


def last_activity(db: Session, s: PracticeSession) -> datetime:
    last_answer = db.scalar(select(func.max(Attempt.answered_at)).where(Attempt.session_id == s.id))
    last_event = db.scalar(
        select(func.max(LearningEvent.created_at)).where(LearningEvent.session_id == s.id)
    )
    return max(t for t in (s.started_at, last_answer, last_event) if t is not None)


def _close(db: Session, s: PracticeSession, reason: str, at: datetime) -> list[Attempt]:
    attempts = list(db.scalars(select(Attempt).where(Attempt.session_id == s.id)).all())
    s.finished_at = at
    s.end_reason = reason
    s.active_sec = active_seconds(attempts)
    _log(db, s, "session_end", at, {"reason": reason, "answered": len(attempts)})
    return attempts


def _close_stale(db: Session, user_id: int, now: datetime) -> list[PracticeSession]:
    limit = timedelta(minutes=settings.SESSION_TIMEOUT_MIN)
    closed = []
    for s in db.scalars(
        select(PracticeSession).where(
            PracticeSession.user_id == user_id, PracticeSession.finished_at.is_(None)
        )
    ).all():
        last = last_activity(db, s)
        if now - last > limit:
            _close(db, s, "timeout", last)
            closed.append(s)
    db.flush()
    return closed


def close_stale_sessions(db: Session, user_id: int, now: datetime | None = None) -> int:
    """Phiên mở mà lâu không hoạt động thì đóng với lý do timeout, tại thời điểm hoạt động cuối.

    Chỉ đóng phiên, không xếp việc AI (hàm này cũng được gọi khi dựng hồ sơ cho AI).
    """
    return len(_close_stale(db, user_id, _now(now)))


# --- Mở phiên --------------------------------------------------------------------------------


def _pick_practice_questions(
    db: Session, user_id: int, course_id: int, skill_id: int, difficulty: int | None, size: int
) -> list[Question]:
    """Ưu tiên câu chưa làm, rồi câu lần gần nhất làm sai, rồi câu làm lâu nhất."""
    query = select(Question).where(
        Question.course_id == course_id,
        Question.skill_id == skill_id,
        Question.lesson_id.is_(None),
        Question.status == "active",
    )
    if difficulty is not None:
        query = query.where(Question.difficulty == difficulty)
    questions = db.scalars(query).all()

    last: dict[int, tuple[datetime, bool]] = {}
    for qid, answered_at, correct in db.execute(
        select(Attempt.question_id, Attempt.answered_at, Attempt.is_correct)
        .where(
            Attempt.user_id == user_id,
            Attempt.skill_id == skill_id,
            Attempt.is_rapid_guess.is_(False),
        )
        .order_by(Attempt.answered_at, Attempt.id)
    ).all():
        last[qid] = (answered_at, correct)

    epoch = datetime.min.replace(tzinfo=UTC)

    def rank(q: Question):
        if q.id not in last:
            return (0, epoch, q.difficulty, q.id)
        answered_at, correct = last[q.id]
        return (2 if correct else 1, answered_at, q.difficulty, q.id)

    return sorted(questions, key=rank)[:size]


def start_session(
    db: Session, user: User, data: StartSessionIn, now: datetime | None = None
) -> SessionOut:
    now = _now(now)
    ensure_learning(db, user, data.course_id)

    if data.mode == "lesson_exercise":
        lesson = db.get(Lesson, data.lesson_id) if data.lesson_id else None
        unit = db.get(Unit, lesson.unit_id) if lesson else None
        if lesson is None or lesson.status != "active" or unit.course_id != data.course_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Bài học không hợp lệ")
        questions = db.scalars(
            select(Question)
            .where(Question.lesson_id == lesson.id, Question.status == "active")
            .order_by(Question.difficulty, Question.id)
            .limit(MAX_LESSON_EXERCISE)
        ).all()
    else:
        skill = db.get(Skill, data.skill_id) if data.skill_id else None
        if skill is None or skill.course_id != data.course_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Kỹ năng không hợp lệ")
        questions = _pick_practice_questions(
            db, user.id, data.course_id, skill.id, data.difficulty, data.size
        )
    if not questions:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Chưa có câu hỏi phù hợp")
    plan_item = None
    if data.plan_item_id is not None:
        plan_item = practice_item(db, user.id, data.course_id, data.plan_item_id)
    origin = "ai_plan" if plan_item is not None else "self"

    # Mỗi người một phiên mở trong một khóa: phiên cũ lâu không động tới thì timeout,
    # còn lại coi như bỏ dở để mở phiên mới.
    closed_courses = {x.course_id for x in _close_stale(db, user.id, now)}
    for old in db.scalars(
        select(PracticeSession).where(
            PracticeSession.user_id == user.id,
            PracticeSession.course_id == data.course_id,
            PracticeSession.finished_at.is_(None),
        )
    ).all():
        _close(db, old, "abandoned", now)
        closed_courses.add(data.course_id)
    db.flush()

    s = PracticeSession(
        user_id=user.id,
        course_id=data.course_id,
        lesson_id=data.lesson_id if data.mode == "lesson_exercise" else None,
        mode=data.mode,
        origin=origin,
        plan_item_id=plan_item.id if plan_item is not None else None,
        started_at=now,
        total=len(questions),
        correct=0,
        active_sec=0,
    )
    try:
        db.add(s)
        db.flush()
        for i, q in enumerate(questions, start=1):
            db.add(PracticeSessionQuestion(session_id=s.id, question_id=q.id, position=i))
        payload = {"mode": data.mode, "origin": origin, "size": len(questions)}
        if data.mode == "practice" and data.skill_id:
            payload["skill_id"] = data.skill_id
        _log(db, s, "session_start", now, payload)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Đang có phiên làm bài khác được mở đồng thời"
        ) from None
    if closed_courses:
        enqueue_safely(db, user.id, closed_courses, "session_closed")
    return get_session(db, user, s.id)


# --- Đọc phiên -------------------------------------------------------------------------------


def _own_session(db: Session, user: User, session_id: int) -> PracticeSession:
    s = db.get(PracticeSession, session_id)
    if s is None or s.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy phiên làm bài")
    return s


def _result(q: Question, a: Attempt) -> AnswerResultOut:
    correct = next(o for o in q.options if o.is_correct)
    return AnswerResultOut(
        question_id=q.id,
        selected_option_id=a.selected_option_id,
        is_correct=a.is_correct,
        is_rapid_guess=a.is_rapid_guess,
        correct_option_id=correct.id,
        explanation=q.explanation,
        options=[
            OptionReviewOut(
                id=o.id,
                label=o.label,
                content=o.content,
                is_correct=o.is_correct,
                rationale=o.rationale,
            )
            for o in q.options
        ],
    )


def get_session(db: Session, user: User, session_id: int) -> SessionOut:
    s = _own_session(db, user, session_id)
    rows = db.execute(
        select(PracticeSessionQuestion.position, Question)
        .join(Question, Question.id == PracticeSessionQuestion.question_id)
        .where(PracticeSessionQuestion.session_id == s.id)
        .order_by(PracticeSessionQuestion.position)
        .options(selectinload(Question.options), selectinload(Question.passage))
    ).all()
    attempts = {
        a.question_id: a
        for a in db.scalars(select(Attempt).where(Attempt.session_id == s.id)).all()
    }
    questions = [
        QuestionOut(
            id=q.id,
            position=pos,
            skill_id=q.skill_id,
            difficulty=q.difficulty,
            content=q.content,
            passage=q.passage.content if q.passage else None,
            options=[OptionOut(id=o.id, label=o.label, content=o.content) for o in q.options],
            result=_result(q, attempts[q.id]) if q.id in attempts else None,
        )
        for pos, q in rows
    ]
    return SessionOut(
        id=s.id,
        course_id=s.course_id,
        mode=s.mode,
        origin=s.origin,
        lesson_id=s.lesson_id,
        unit_id=s.unit_id,
        started_at=s.started_at,
        finished_at=s.finished_at,
        end_reason=s.end_reason,
        total=s.total,
        answered=len(attempts),
        correct=s.correct,
        active_sec=s.active_sec,
        questions=questions,
    )


def current_session(
    db: Session, user: User, course_id: int, now: datetime | None = None
) -> SessionOut | None:
    """Phiên đang mở trong khóa (để làm tiếp); phiên quá hạn được đóng trước."""
    published_course(db, course_id)
    closed_courses = {x.course_id for x in _close_stale(db, user.id, _now(now))}
    db.commit()
    if closed_courses:
        enqueue_safely(db, user.id, closed_courses, "session_closed")
    s = db.scalar(
        select(PracticeSession).where(
            PracticeSession.user_id == user.id,
            PracticeSession.course_id == course_id,
            PracticeSession.finished_at.is_(None),
        )
    )
    return get_session(db, user, s.id) if s else None


# --- Trả lời, ghi thao tác, nộp --------------------------------------------------------------


def _open_session(db: Session, user: User, session_id: int, now: datetime) -> PracticeSession:
    s = _own_session(db, user, session_id)
    ensure_learning(db, user, s.course_id)
    if s.finished_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Phiên làm bài đã kết thúc")
    last = last_activity(db, s)
    if now - last > timedelta(minutes=settings.SESSION_TIMEOUT_MIN):
        _close(db, s, "timeout", last)
        db.commit()
        enqueue_safely(db, user.id, {s.course_id}, "session_closed")
        raise HTTPException(status.HTTP_409_CONFLICT, "Phiên làm bài đã hết hạn")
    return s


def _in_session(db: Session, s: PracticeSession, question_id: int) -> bool:
    return (
        db.scalar(
            select(PracticeSessionQuestion.position).where(
                PracticeSessionQuestion.session_id == s.id,
                PracticeSessionQuestion.question_id == question_id,
            )
        )
        is not None
    )


def _rapid_guess_ms(db: Session, course_id: int) -> int:
    """Ngưỡng đoán mò: khóa khai báo riêng (khối ai trong course.json) hoặc mặc định."""
    course = db.get(Course, course_id)  # đã nạp khi kiểm ghi danh, không thêm truy vấn
    return parse_course_config(course.config).ai.rapid_guess_ms or settings.RAPID_GUESS_MS


def answer(
    db: Session, user: User, session_id: int, data: AnswerIn, now: datetime | None = None
) -> AnswerResultOut:
    now = _now(now)
    s = _open_session(db, user, session_id, now)
    if not _in_session(db, s, data.question_id):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Câu hỏi không thuộc phiên này")
    if db.scalar(
        select(Attempt.id).where(
            Attempt.session_id == s.id, Attempt.question_id == data.question_id
        )
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "Câu này đã được trả lời")

    q = db.scalar(
        select(Question)
        .where(Question.id == data.question_id)
        .options(selectinload(Question.options))
    )
    chosen: QuestionOption | None = None
    if data.selected_option_id is not None:
        chosen = next((o for o in q.options if o.id == data.selected_option_id), None)
        if chosen is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Phương án không hợp lệ")

    a = Attempt(
        session_id=s.id,
        user_id=user.id,
        question_id=q.id,
        skill_id=q.skill_id,
        selected_option_id=chosen.id if chosen else None,
        is_correct=bool(chosen and chosen.is_correct),
        time_spent_ms=data.time_spent_ms,
        answer_changes=data.answer_changes,
        used_hint=data.used_hint,
        is_rapid_guess=chosen is not None and data.time_spent_ms < _rapid_guess_ms(db, s.course_id),
        answered_at=now,
    )
    db.add(a)
    if a.is_correct:
        s.correct += 1
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Câu này đã được trả lời") from None
    return _result(q, a)


def record_events(
    db: Session,
    user: User,
    session_id: int,
    events: list[SessionEventIn],
    now: datetime | None = None,
) -> None:
    now = _now(now)
    s = _open_session(db, user, session_id, now)
    valid_qids = set(
        db.scalars(
            select(PracticeSessionQuestion.question_id).where(
                PracticeSessionQuestion.session_id == s.id
            )
        ).all()
    )
    for ev in events:
        if ev.question_id is not None and ev.question_id not in valid_qids:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "Câu hỏi không thuộc phiên này"
            )
        _log(db, s, ev.type, event_time(ev.at, now), ev.payload, ev.question_id)
    db.commit()


def finish(
    db: Session, user: User, session_id: int, reason: str, now: datetime | None = None
) -> SessionSummaryOut:
    now = _now(now)
    s = _open_session(db, user, session_id, now)
    attempts = _close(db, s, reason, now)
    out = SessionSummaryOut(
        id=s.id,
        end_reason=s.end_reason,
        total=s.total,
        answered=len(attempts),
        correct=s.correct,
        rapid_guesses=sum(a.is_rapid_guess for a in attempts),
        percent=round(100 * s.correct / s.total) if s.total else 0,
        active_sec=s.active_sec,
    )
    user_id, course_id = user.id, s.course_id
    # Phiên nộp bài: đối chiếu dự đoán trước đó với kết quả thật trong cùng giao dịch đóng phiên
    if s.end_reason == "submitted":
        record_actual(db, s)
        mark_item_done(db, s.plan_item_id)
    db.commit()
    # Sau mỗi phiên, AI phân tích lại cách học (chạy nền); phiên nộp bài đánh giá thêm năng lực,
    # rồi lập lại lộ trình nếu người học đã có lộ trình (chạy sau mastery nên đọc kết quả mới)
    tasks = ("behavior", "mastery") if s.end_reason == "submitted" else ("behavior",)
    if s.end_reason == "submitted" and has_plan(db, user_id, course_id):
        tasks = (*tasks, "plan")
    enqueue_safely(db, user_id, {course_id}, "session_end", tasks=tasks)
    return out
