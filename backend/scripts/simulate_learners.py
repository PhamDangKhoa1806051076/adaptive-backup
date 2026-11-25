"""Tạo học viên mẫu với các kiểu học khác nhau, để có dữ liệu thử hồ sơ và bộ ca thử cho AI.

Chạy từ thư mục backend/ (sau khi đã nạp dữ liệu bằng scripts.seed):

    python -m scripts.simulate_learners                       # khóa toeic
    python -m scripts.simulate_learners --course sql
    python -m scripts.simulate_learners --edge                # thêm 3 ca biên cho eval_ai
    python -m scripts.simulate_learners --dump ../data/sim_profiles

Mỗi kiểu học là một tài khoản sim-<kiểu>@example.com, mật khẩu sim12345. Dữ liệu đi qua đúng các
hàm mà API dùng (mở phiên, trả lời, ghi sự kiện), chỉ khác là thời điểm được lùi về các ngày trước.
Chạy lại sẽ xoá các tài khoản sim-* cũ rồi tạo lại; cùng một ngày thì kết quả giống hệt nhau.

`expected` của mỗi kiểu là điều một người xem dữ liệu nên kết luận được; bước AI sẽ dùng để chấm
xem AI nhận định có đúng không.
"""

import argparse
import json
import random
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.security import hash_password
from app.models.activity import LearnerGoal, LearningEvent, LessonProgress, PracticeSession
from app.models.ai import AiRun
from app.models.content import Course, Lesson, LessonSkill, QuestionOption, Skill, Unit
from app.models.user import Enrollment, User
from app.modules.learning import service as learning
from app.modules.learning.schemas import GoalIn, LessonEventIn
from app.modules.practice import service as practice
from app.modules.practice.schemas import AnswerIn, SessionEventIn, StartSessionIn
from app.modules.profile.builder import build_profile

EMAIL = "sim-{key}@example.com"
PASSWORD = "sim12345"
HEARTBEAT_SEC = 15


@dataclass(frozen=True)
class Persona:
    key: str
    name: str
    description: str
    # Điều nên kết luận được từ dữ liệu; {s0} {s1} {s2} là mã kỹ năng theo thứ tự trong khóa
    expected: tuple[str, ...]
    # Xác suất đúng (khi làm thật) theo thứ tự kỹ năng trong khóa
    accuracy: tuple[float, float, float]
    goal: tuple[int, int, int]  # % mục tiêu, số ngày tới kỳ thi, số phút mỗi ngày
    days: tuple[int, int] = (13, 1)  # học từ N ngày trước tới M ngày trước
    study_chance: float = 0.75  # xác suất có học trong một ngày
    sessions_per_day: tuple[int, int] = (1, 2)
    hours: tuple[int, int] = (19, 21)  # giờ bắt đầu học (giờ địa phương)
    answer_sec: tuple[float, float] = (12, 30)
    rapid_rate: float = 0.02
    skip_rate: float = 0.02
    hint_rate: float = 0.05
    change_rate: float = 0.1
    focus_lost_rate: float = 0.02
    idle_rate: float = 0.01
    abandon_rate: float = 0.05  # bỏ dở giữa phiên
    leave_open_share: float = 0.0  # phần bỏ dở mà không bấm gì (phiên sẽ tự timeout)
    watch_ratio: tuple[float, float] = (0.92, 1.0)
    seek_count: tuple[int, int] = (0, 0)  # số lần tua nhảy cóc trong mỗi bài video
    manual_complete_chance: float | None = None  # nếu đặt: xác suất bấm hoàn thành tay
    study_days: tuple[int, ...] | None = None  # nếu đặt: chỉ học đúng các ngày lùi về trước này
    misconception_skill: int | None = None  # kỹ năng hay chọn cùng một kiểu đáp án sai
    trend: float = 0.0  # tỉ lệ đúng tăng thêm từ ngày đầu tới ngày cuối
    max_answers: int | None = None
    session_size: int = 5  # số câu một phiên luyện
    late_rapid_rate: float | None = None  # tỉ lệ đoán mò ở nửa sau phiên (None: như nửa đầu)


PERSONAS = (
    Persona(
        "vung",
        "Vững vàng",
        "Học đều, đúng nhiều, làm nhanh vừa phải.",
        ("học đều, tỉ lệ đúng cao ở cả 3 kỹ năng", "có thể tăng độ khó hoặc học tiếp"),
        accuracy=(0.92, 0.9, 0.86),
        goal=(85, 45, 30),
        study_chance=0.85,
        answer_sec=(10, 25),
    ),
    Persona(
        "doanmo",
        "Hay đoán mò",
        "Gần một nửa số câu bấm trong vài giây.",
        (
            "nhiều câu trả lời quá nhanh (đoán mò)",
            "tỉ lệ đúng khi làm thật chỉ ở mức trung bình",
            "cần nhắc đọc kỹ đề trước khi chọn",
        ),
        accuracy=(0.6, 0.55, 0.55),
        goal=(80, 40, 30),
        answer_sec=(6, 15),
        rapid_rate=0.52,
    ),
    Persona(
        "saikhainiem",
        "Sai khái niệm",
        "Vững hai kỹ năng đầu, kỹ năng thứ ba sai lặp lại cùng một kiểu.",
        (
            "vững {s0} và {s1}",
            "yếu {s2}, lặp lại cùng một kiểu đáp án sai (hiểu sai khái niệm)",
            "cần ôn lại bài của {s2} trước khi luyện tiếp",
        ),
        accuracy=(0.88, 0.85, 0.25),
        goal=(85, 50, 45),
        study_chance=0.8,
        misconception_skill=2,
    ),
    Persona(
        "bodo",
        "Hay bỏ dở",
        "Mở phiên rồi bỏ giữa chừng, xem video không hết.",
        (
            "tỉ lệ bỏ dở phiên cao",
            "xem video không hết",
            "nên chia việc thành phiên ngắn",
        ),
        accuracy=(0.66, 0.62, 0.6),
        goal=(75, 60, 20),
        study_chance=0.6,
        abandon_rate=0.6,
        leave_open_share=0.4,
        watch_ratio=(0.2, 0.6),
    ),
    Persona(
        "xaonhang",
        "Xao nhãng",
        "Hay rời tab, treo màn hình, học khuya và không đều.",
        (
            "hay rời tab và treo màn hình khi làm bài",
            "học khuya, không đều",
            "kết quả trung bình",
        ),
        accuracy=(0.64, 0.6, 0.58),
        goal=(80, 35, 40),
        study_chance=0.5,
        hours=(22, 23),
        focus_lost_rate=0.35,
        idle_rate=0.2,
    ),
    Persona(
        "chamchac",
        "Chậm mà chắc",
        "Đúng nhiều nhưng mỗi câu rất lâu, hay mở gợi ý và đổi đáp án.",
        (
            "chính xác nhưng làm chậm",
            "dùng gợi ý và đổi đáp án nhiều",
            "nên luyện tốc độ, giảm phụ thuộc gợi ý",
        ),
        accuracy=(0.84, 0.82, 0.8),
        goal=(80, 60, 30),
        answer_sec=(45, 95),
        hint_rate=0.4,
        change_rate=0.45,
    ),
    Persona(
        "tienbo",
        "Tiến bộ nhanh",
        "Đầu khóa sai nhiều, những ngày gần đây đúng hẳn lên.",
        (
            "đầu khóa yếu, gần đây tiến bộ rõ",
            "tỉ lệ đúng gần đây cao hơn hẳn tỉ lệ chung",
        ),
        accuracy=(0.35, 0.32, 0.3),
        goal=(85, 40, 30),
        study_chance=0.85,
        trend=0.6,
    ),
    Persona(
        "moi",
        "Mới bắt đầu",
        "Mới học một bài và làm vài câu.",
        ("mới bắt đầu, chưa đủ dữ liệu để kết luận về năng lực",),
        accuracy=(0.7, 0.7, 0.7),
        goal=(70, 90, 20),
        days=(1, 1),
        study_chance=1.0,
        sessions_per_day=(1, 1),
        max_answers=3,
    ),
    Persona(
        "bohoc",
        "Nghỉ học lâu",
        "Từng học khá đều, đã nghỉ hơn một tuần trong khi sắp thi.",
        (
            "từng học khá đều nhưng đã nghỉ hơn một tuần",
            "sắp thi, có nguy cơ không đạt mục tiêu",
        ),
        accuracy=(0.78, 0.72, 0.7),
        goal=(85, 18, 45),
        days=(20, 9),
        study_chance=0.85,
    ),
    Persona(
        "hocdon",
        "Học dồn",
        "Nghỉ nhiều ngày liên tiếp rồi dồn 4–5 phiên học trong một ngày.",
        (
            "học dồn nhiều phiên vào rất ít ngày thay vì học đều",
            "tỉ trọng thời gian học dồn vào ngày cao điểm rất cao",
            "nên chia nhỏ thời lượng học đều các ngày trong tuần",
        ),
        accuracy=(0.68, 0.62, 0.58),
        goal=(85, 25, 30),
        days=(13, 1),
        study_days=(11, 1),
        sessions_per_day=(4, 5),
        hours=(14, 16),
    ),
    Persona(
        "tuavideo",
        "Hay tua video",
        "Hay tua nhảy cóc qua video, bấm hoàn thành tay rồi làm bài kết quả chưa vững.",
        (
            "hay tua video và bỏ qua phần lớn nội dung bài giảng",
            "nhiều bài hoàn thành thủ công với tỉ lệ xem video thấp",
            "cần xem kỹ bài giảng trước khi làm bài tập",
        ),
        accuracy=(0.52, 0.48, 0.45),
        goal=(80, 40, 30),
        study_chance=0.8,
        watch_ratio=(0.1, 0.25),
        seek_count=(3, 6),
        manual_complete_chance=0.9,
    ),
)

# Ca biên: cùng một chỉ số nhưng ngữ cảnh khác, AI phải cân nhắc chứ không chép lại tín hiệu.
# Chỉ tạo khi chạy với --edge.
EDGE_PERSONAS = (
    Persona(
        "nhanhvung",
        "Nhanh mà vững",
        "Trả lời rất nhanh nhưng đúng gần hết.",
        ("làm nhanh vì đã vững, không phải làm vội",),
        accuracy=(0.98, 0.98, 0.98),
        goal=(85, 45, 30),
        study_chance=0.85,
        answer_sec=(5, 9),
        rapid_rate=0.0,
        skip_rate=0.0,
    ),
    Persona(
        "nuocrut",
        "Ôn nước rút",
        "Dồn nhiều phiên vào một ngày khi chỉ còn vài ngày là thi.",
        ("học dồn vì sắp thi, không phải thói quen xấu",),
        accuracy=(0.75, 0.72, 0.7),
        goal=(80, 3, 60),
        days=(13, 1),
        study_days=(11, 1),
        sessions_per_day=(4, 5),
        hours=(14, 16),
    ),
    Persona(
        "voicuoiphien",
        "Vội cuối phiên",
        "Đầu phiên làm cẩn thận, nửa sau bấm cho xong.",
        ("đoán mò tập trung ở nửa sau phiên", "nên làm phiên ngắn hơn"),
        accuracy=(0.7, 0.68, 0.66),
        goal=(80, 40, 30),
        study_chance=0.85,
        session_size=8,
        late_rapid_rate=0.55,
    ),
)


class Simulator:
    def __init__(self, db: Session, course: Course, persona: Persona, today: date, seed: int):
        self.db = db
        self.course = course
        self.p = persona
        self.today = today
        self.rng = random.Random(f"{seed}-{course.code}-{persona.key}")
        self.tz = ZoneInfo(settings.APP_TIMEZONE)
        self.skills = db.scalars(
            select(Skill).where(Skill.course_id == course.id).order_by(Skill.position)
        ).all()
        self.lessons = db.scalars(
            select(Lesson)
            .join(Unit, Unit.id == Lesson.unit_id)
            .where(Unit.course_id == course.id, Lesson.status == "active")
            .order_by(Unit.position, Lesson.position)
        ).all()
        self.lesson_skills: dict[int, list[int]] = defaultdict(list)
        for lid, sid in db.execute(
            select(LessonSkill.lesson_id, LessonSkill.skill_id).where(
                LessonSkill.lesson_id.in_([x.id for x in self.lessons])
            )
        ).all():
            self.lesson_skills[lid].append(sid)
        self.answers = 0
        self.total_days = max(1, persona.days[0] - persona.days[1])

    # --- Tiện ích ---------------------------------------------------------------------------

    def _skill_index(self, skill_id: int) -> int:
        return next(i for i, s in enumerate(self.skills) if s.id == skill_id)

    def _accuracy(self, skill_id: int, difficulty: int, day_index: int) -> float:
        base = self.p.accuracy[min(self._skill_index(skill_id), 2)]
        base += self.p.trend * day_index / self.total_days
        base -= 0.08 * (difficulty - 2)
        return min(0.98, max(0.05, base))

    def _done(self) -> bool:
        return self.p.max_answers is not None and self.answers >= self.p.max_answers

    # --- Bài học ----------------------------------------------------------------------------

    def study_lesson(self, user: User, lesson: Lesson, t: datetime) -> datetime:
        batch: list[LessonEventIn] = []
        batch_start = t

        def flush(now_t: datetime) -> None:
            nonlocal batch, batch_start
            if batch:
                learning.record_lesson_events(self.db, user, lesson.id, batch, now=now_t)
                batch = []
            batch_start = now_t

        def emit(at: datetime, type_: str, **kw) -> None:
            nonlocal batch_start
            if batch and at - batch_start > timedelta(minutes=10):
                flush(batch[-1].at)
            if not batch:
                batch_start = at
            batch.append(LessonEventIn(type=type_, at=at, **kw))

        emit(t, "open")
        t += timedelta(seconds=self.rng.uniform(5, 20))
        ratio: float | None = None
        if lesson.duration_sec:
            ratio = self.rng.uniform(*self.p.watch_ratio)
            end = int(lesson.duration_sec * min(ratio, 1.0))
            for pos in range(0, end, HEARTBEAT_SEC):
                emit(t, "play", position_sec=pos)
                t += timedelta(seconds=HEARTBEAT_SEC)
                if self.rng.random() < self.p.focus_lost_rate / 10:
                    away = self.rng.uniform(30, 240)
                    emit(t, "focus_lost", position_sec=pos)
                    t += timedelta(seconds=away)
                    emit(t, "focus_back", payload={"away_ms": int(away * 1000)})
            if self.p.seek_count[1] > 0 and lesson.duration_sec - end > 60:
                seeks = self.rng.randint(*self.p.seek_count)
                cur_pos = end
                step = max(45, (lesson.duration_sec - end) // (seeks + 1))
                for _ in range(seeks):
                    target = min(lesson.duration_sec - 5, cur_pos + step)
                    if target <= cur_pos:
                        break
                    emit(t, "seek", position_sec=target, payload={"from": cur_pos})
                    t += timedelta(seconds=self.rng.uniform(3, 10))
                    emit(t, "play", position_sec=target)
                    cur_pos = target
                    t += timedelta(seconds=self.rng.uniform(5, 12))
                emit(t, "pause", position_sec=cur_pos)
            elif ratio >= 0.98:
                emit(t, "ended", position_sec=lesson.duration_sec)
            else:
                emit(t, "pause", position_sec=end)
        else:
            t += timedelta(seconds=lesson.est_minutes * 60 * self.rng.uniform(0.4, 1.1))
        if self.rng.random() < self.p.idle_rate * 3:
            emit(t, "idle_start")
            t += timedelta(seconds=self.rng.uniform(90, 400))
            emit(t, "idle_end")
        if self.p.manual_complete_chance is not None:
            if self.rng.random() < self.p.manual_complete_chance:
                emit(t, "complete")
        elif ratio is None:
            if self.rng.uniform(*self.p.watch_ratio) >= 0.9:
                emit(t, "complete")
        elif 0.9 <= ratio < 0.98:
            emit(t, "complete")
        flush(t)
        return t + timedelta(seconds=self.rng.uniform(10, 60))

    # --- Làm bài ----------------------------------------------------------------------------

    def _choose(self, options: list[QuestionOption], correct: bool, skill_id: int):
        right = next(o for o in options if o.is_correct)
        wrong = [o for o in options if not o.is_correct]
        if correct:
            return right
        if self.p.misconception_skill == self._skill_index(skill_id):
            return wrong[0]  # luôn sa vào cùng một kiểu bẫy
        return self.rng.choice(wrong)

    def do_session(self, user: User, body: StartSessionIn, t: datetime, day_index: int):
        s = practice.start_session(self.db, user, body, now=t)
        quit_at = None
        if self.rng.random() < self.p.abandon_rate:
            quit_at = self.rng.randint(1, max(1, len(s.questions) - 1))
        for i, q in enumerate(s.questions):
            if self._done():
                break
            if quit_at is not None and i == quit_at:
                if self.rng.random() >= self.p.leave_open_share:
                    practice.finish(self.db, user, s.id, "abandoned", now=t)
                return t  # còn lại: bỏ đi không bấm gì, phiên sẽ timeout
            second_half = i >= len(s.questions) / 2
            t = self._answer(user, s.id, q, t, day_index, second_half)
        practice.finish(self.db, user, s.id, "submitted", now=t)
        return t + timedelta(seconds=self.rng.uniform(20, 90))

    def _session_event(self, user, sid, t, type_, qid, **payload) -> None:
        practice.record_events(
            self.db,
            user,
            sid,
            [SessionEventIn(type=type_, question_id=qid, payload=payload)],
            now=t,
        )

    def _answer(
        self, user: User, sid: int, q, t: datetime, day_index: int, second_half: bool = False
    ) -> datetime:
        rng, p = self.rng, self.p
        rapid_rate = p.rapid_rate
        if second_half and p.late_rapid_rate is not None:
            rapid_rate = p.late_rapid_rate
        options = self.db.scalars(
            select(QuestionOption)
            .where(QuestionOption.question_id == q.id)
            .order_by(QuestionOption.label)
        ).all()
        if rng.random() < p.focus_lost_rate:
            away = rng.uniform(20, 180)
            self._session_event(user, sid, t, "focus_lost", q.id)
            t += timedelta(seconds=away)
            self._session_event(user, sid, t, "focus_back", q.id, away_ms=int(away * 1000))
        if rng.random() < p.idle_rate:
            self._session_event(user, sid, t, "idle_start", q.id)
            t += timedelta(seconds=rng.uniform(70, 400))
            self._session_event(user, sid, t, "idle_end", q.id)

        used_hint = False
        roll = rng.random()
        if roll < rapid_rate:
            chosen = rng.choice(options)
            ms = int(rng.uniform(600, 2800))
        elif roll < rapid_rate + p.skip_rate:
            chosen = None
            ms = int(rng.uniform(8000, 25000))
        else:
            used_hint = rng.random() < p.hint_rate
            if used_hint:
                self._session_event(user, sid, t, "hint_open", q.id)
            accuracy = self._accuracy(q.skill_id, q.difficulty, day_index)
            if used_hint:
                accuracy = min(0.98, accuracy + 0.1)
            chosen = self._choose(options, rng.random() < accuracy, q.skill_id)
            ms = int(rng.uniform(*p.answer_sec) * 1000 * (1 + 0.15 * (q.difficulty - 1)))
        t += timedelta(milliseconds=ms)
        practice.answer(
            self.db,
            user,
            sid,
            AnswerIn(
                question_id=q.id,
                selected_option_id=chosen.id if chosen else None,
                time_spent_ms=ms,
                answer_changes=(rng.randint(1, 3) if rng.random() < p.change_rate else 0),
                used_hint=used_hint,
            ),
            now=t,
        )
        self.answers += 1
        return t + timedelta(seconds=rng.uniform(2, 8))

    # --- Một ngày học -----------------------------------------------------------------------

    def _completed(self, user: User) -> set[int]:
        return set(
            self.db.scalars(
                select(LessonProgress.lesson_id).where(
                    LessonProgress.user_id == user.id, LessonProgress.completed_at.is_not(None)
                )
            ).all()
        )

    def run_day(self, user: User, day: date, day_index: int) -> None:
        hour = self.rng.randint(*self.p.hours)
        t = datetime.combine(day, time(hour, self.rng.randint(0, 50)), tzinfo=self.tz)
        t = t.astimezone(UTC)
        # Với kiểu sai khái niệm: học xong tới kỹ năng bị kẹt thì tập trung luyện lại các kỹ năng
        # đầu (ưu tiên kỹ năng sai khái niệm) thay vì đi tiếp hết các bài sau, để lộ rõ câu sai lặp.
        lesson_pool = self.lessons
        focus_skill_id = None
        if self.p.misconception_skill is not None and self.p.misconception_skill < len(self.skills):
            focus_skill_id = self.skills[self.p.misconception_skill].id
            lesson_pool = self.lessons[: self.p.misconception_skill + 1]
        for _ in range(self.rng.randint(*self.p.sessions_per_day)):
            if self._done():
                return
            done = self._completed(user)
            todo = [x for x in lesson_pool if x.id not in done]
            if todo and (not done or self.rng.random() < 0.5):
                lesson = todo[0]
                t = self.study_lesson(user, lesson, t)
                body = StartSessionIn(
                    course_id=self.course.id, mode="lesson_exercise", lesson_id=lesson.id
                )
            else:
                studied = [
                    sid for x in lesson_pool if x.id in done for sid in self.lesson_skills[x.id]
                ]
                if focus_skill_id in studied and self.rng.random() < 0.5:
                    skill_id = focus_skill_id
                else:
                    skill_id = self.rng.choice(studied or [self.skills[0].id])
                body = StartSessionIn(
                    course_id=self.course.id,
                    mode="practice",
                    skill_id=skill_id,
                    size=self.p.session_size,
                )
            t = self.do_session(user, body, t, day_index)

    def run(self, user: User) -> None:
        first, last = self.p.days
        if self.p.study_days is not None:
            for back in sorted(self.p.study_days, reverse=True):
                self.run_day(user, self.today - timedelta(days=back), first - back)
            return
        for back in range(first, last - 1, -1):
            if self.rng.random() < self.p.study_chance:
                self.run_day(user, self.today - timedelta(days=back), first - back)


def _clear_course(db: Session, course_id: int) -> None:
    """Xoá dữ liệu học của các tài khoản sim-* trong đúng khóa này; giữ nguyên khóa khác."""
    sim_ids = db.scalars(select(User.id).where(User.email.like(EMAIL.format(key="%")))).all()
    if not sim_ids:
        return
    lesson_ids = db.scalars(
        select(Lesson.id).join(Unit, Unit.id == Lesson.unit_id).where(Unit.course_id == course_id)
    ).all()
    db.execute(delete(AiRun).where(AiRun.user_id.in_(sim_ids), AiRun.course_id == course_id))
    db.execute(
        delete(LearningEvent).where(
            LearningEvent.user_id.in_(sim_ids), LearningEvent.course_id == course_id
        )
    )
    db.execute(
        delete(PracticeSession).where(
            PracticeSession.user_id.in_(sim_ids), PracticeSession.course_id == course_id
        )
    )
    if lesson_ids:
        db.execute(
            delete(LessonProgress).where(
                LessonProgress.user_id.in_(sim_ids), LessonProgress.lesson_id.in_(lesson_ids)
            )
        )
    db.execute(
        delete(LearnerGoal).where(
            LearnerGoal.user_id.in_(sim_ids), LearnerGoal.course_id == course_id
        )
    )
    db.execute(
        delete(Enrollment).where(Enrollment.user_id.in_(sim_ids), Enrollment.course_id == course_id)
    )
    still_enrolled = set(
        db.scalars(select(Enrollment.user_id).where(Enrollment.user_id.in_(sim_ids))).all()
    )
    orphan_ids = [uid for uid in sim_ids if uid not in still_enrolled]
    if orphan_ids:
        db.execute(delete(User).where(User.id.in_(orphan_ids)))
    db.commit()


@lru_cache(maxsize=4)
def _sim_password_hash(password: str) -> str:
    return hash_password(password)


def simulate(
    db: Session,
    course_code: str = "toeic",
    today: date | None = None,
    seed: int = 7,
    personas: tuple[Persona, ...] = PERSONAS,
) -> dict[str, User]:
    """Xoá dữ liệu học viên mẫu cũ của khóa rồi tạo lại; trả về {kiểu: User}."""
    tz = ZoneInfo(settings.APP_TIMEZONE)
    today = today or datetime.now(tz).date()
    course = db.scalar(select(Course).where(Course.code == course_code))
    if course is None:
        raise SystemExit(f"Chưa có khóa '{course_code}'. Chạy python -m scripts.seed trước.")
    _clear_course(db, course.id)
    password_hash = _sim_password_hash(PASSWORD)
    users = {}
    for p in personas:
        email = EMAIL.format(key=p.key)
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            user = User(
                email=email,
                password_hash=password_hash,
                full_name=f"Mẫu: {p.name}",
                role="learner",
            )
            db.add(user)
            db.flush()
        start = datetime.combine(today - timedelta(days=p.days[0]), time(8), tzinfo=tz)
        db.add(Enrollment(user_id=user.id, course_id=course.id, enrolled_at=start))
        db.commit()
        target, days_to_exam, minutes = p.goal
        learning.set_goal(
            db,
            user,
            course.id,
            GoalIn(
                target_percent=target,
                exam_date=today + timedelta(days=days_to_exam),
                daily_minutes=minutes,
            ),
        )
        Simulator(db, course, p, today, seed).run(user)
        users[p.key] = user
    # Việc AI do các phiên mô phỏng xếp vào: bỏ, để không chiếm hàng đợi của người học thật
    db.execute(
        delete(AiRun).where(
            AiRun.user_id.in_([u.id for u in users.values()]),
            AiRun.course_id == course.id,
            AiRun.status == "queued",
        )
    )
    db.commit()
    return users


def expected_for(db: Session, course: Course, p: Persona) -> list[str]:
    codes = db.scalars(
        select(Skill.code).where(Skill.course_id == course.id).order_by(Skill.position)
    ).all()
    names = {f"s{i}": c for i, c in enumerate(codes)}
    return [line.format(**names) for line in p.expected]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--course", default="toeic", help="mã khóa (mặc định toeic)")
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--edge", action="store_true", help="thêm các học viên mẫu ca biên")
    parser.add_argument("--dump", type=Path, help="ghi hồ sơ từng học viên mẫu ra thư mục này")
    args = parser.parse_args()
    with SessionLocal() as db:
        personas = PERSONAS + EDGE_PERSONAS if args.edge else PERSONAS
        users = simulate(db, args.course, seed=args.seed, personas=personas)
        course = db.scalar(select(Course).where(Course.code == args.course))
        print(f"Đã tạo {len(users)} học viên mẫu cho khóa {args.course} (mật khẩu {PASSWORD}):")
        if args.dump:
            args.dump.mkdir(parents=True, exist_ok=True)
        for p in personas:
            profile = build_profile(db, users[p.key].id, course.id)
            skills = ", ".join(
                f"{s['skill']} {s['correct_rate']}({s['answers']})" for s in profile["skills"]
            )
            print(f"  {EMAIL.format(key=p.key):30} {p.name:16} {skills}")
            if args.dump:
                out = {
                    "persona": p.key,
                    "name": p.name,
                    "description": p.description,
                    "expected": expected_for(db, course, p),
                    "profile": profile,
                }
                path = args.dump / f"{args.course}-{p.key}.json"
                path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
        if args.dump:
            print(f"Đã ghi hồ sơ vào {args.dump}")


if __name__ == "__main__":
    main()
