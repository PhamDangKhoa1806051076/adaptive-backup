"""Tạo 2 tài khoản demo có lịch sử học ~3 tuần để trình diễn các chức năng AI.

Chạy từ thư mục backend/ (sau khi đã nạp dữ liệu bằng scripts.seed):

    python -m scripts.demo_accounts            # tạo (hoặc tạo lại) 2 tài khoản demo
    python -m scripts.demo_accounts --ai       # xếp việc AI (hành vi → năng lực → lộ trình)
    python -m scripts.demo_accounts --status   # xem các việc AI của 2 tài khoản đã xong chưa

Hai tài khoản (mật khẩu demo12345), khóa TOEIC, đã học 9 bài đầu theo đúng thứ tự tiên quyết:

- demo-an@example.com   Nguyễn Minh An: học đều buổi tối, đúng nhiều; đang chững ở Câu bị động và
  Động từ nguyên mẫu / V-ing.
- demo-binh@example.com Trần Thu Bình: học khuya, thất thường, hay đoán mò và bỏ dở; vững từ loại
  nhưng yếu hẳn nhóm Động từ, chọn sai lặp lại cùng một kiểu ở Thì động từ.

Chỉ đụng tới 2 tài khoản này: chạy lại thì xoá đúng 2 tài khoản đó (kèm dữ liệu) rồi tạo lại.
Lúc tạo dữ liệu không xếp việc AI nào, để không chiếm máy chạy AI; việc AI xếp riêng bằng --ai và
do luồng nền của backend đang chạy xử lý (lần lượt từng việc).
"""

import argparse
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.security import hash_password
from app.models.ai import AiRun
from app.models.content import Course, QuestionOption
from app.models.user import Enrollment, User
from app.modules.ai.queue import enqueue
from app.modules.learning import service as learning
from app.modules.learning.schemas import GoalIn, LessonEventIn
from app.modules.practice import service as practice
from app.modules.practice.schemas import StartSessionIn
from app.modules.profile.builder import build_profile
from scripts.simulate_learners import Persona, Simulator

PASSWORD = "demo12345"
COURSE = "toeic"
AI_ORDER = ("behavior", "mastery", "plan")  # lộ trình đọc kết quả hai việc trước


@dataclass(frozen=True)
class Demo:
    email: str
    name: str
    persona: Persona
    skill_accuracy: dict[str, float]  # tỉ lệ đúng khi làm thật, theo mã kỹ năng
    misconception: frozenset[str] = frozenset()  # kỹ năng hay sa vào cùng một đáp án sai
    lessons: int = 9  # số bài đầu khóa đã học


def _persona(key: str, name: str, **kw) -> Persona:
    base = Persona(key, name, "", (), accuracy=(0.7, 0.7, 0.7), goal=(80, 40, 30))
    return replace(base, **kw)


DEMOS = (
    Demo(
        email="demo-an@example.com",
        name="Nguyễn Minh An",
        persona=_persona(
            "an",
            "Học đều, khá vững",
            goal=(85, 40, 30),
            days=(21, 1),
            study_chance=0.85,
            sessions_per_day=(2, 3),
            hours=(19, 21),
            answer_sec=(12, 28),
            rapid_rate=0.02,
            skip_rate=0.01,
            hint_rate=0.06,
            change_rate=0.12,
            focus_lost_rate=0.02,
            idle_rate=0.01,
            abandon_rate=0.04,
            watch_ratio=(0.93, 1.0),
            trend=0.06,
            session_size=10,
        ),
        skill_accuracy={
            "pos_noun": 0.93,
            "pos_adjective": 0.9,
            "pos_adverb": 0.88,
            "pronoun": 0.9,
            "verb_sva": 0.86,
            "verb_tense_basic": 0.82,
            "verb_passive": 0.66,
            "verb_nonfinite": 0.6,
            "preposition": 0.8,
        },
    ),
    Demo(
        email="demo-binh@example.com",
        name="Trần Thu Bình",
        persona=_persona(
            "binh",
            "Hay đoán mò, yếu ngữ pháp động từ",
            goal=(80, 25, 45),
            days=(18, 1),
            study_chance=0.75,
            sessions_per_day=(2, 4),
            hours=(22, 23),
            answer_sec=(7, 16),
            rapid_rate=0.33,
            skip_rate=0.04,
            hint_rate=0.05,
            change_rate=0.1,
            focus_lost_rate=0.15,
            idle_rate=0.06,
            abandon_rate=0.18,
            leave_open_share=0.3,
            watch_ratio=(0.35, 0.8),
            session_size=10,
        ),
        skill_accuracy={
            "pos_noun": 0.75,
            "pos_adjective": 0.7,
            "pos_adverb": 0.66,
            "pronoun": 0.68,
            "verb_sva": 0.4,
            "verb_tense_basic": 0.3,
            "verb_passive": 0.36,
            "verb_nonfinite": 0.42,
            "preposition": 0.62,
        },
        misconception=frozenset({"verb_tense_basic"}),
    ),
)


class DemoSimulator(Simulator):
    """Như Simulator nhưng tỉ lệ đúng theo từng kỹ năng, chỉ học N bài đầu, luyện đủ mọi kỹ năng."""

    def __init__(self, db, course, demo: Demo, today: date, seed: int):
        super().__init__(db, course, demo.persona, today, seed)
        self.demo = demo
        self.code = {s.id: s.code for s in self.skills}
        self.lessons = self.lessons[: demo.lessons]
        self.answered: dict[int, int] = {}

    def _accuracy(self, skill_id: int, difficulty: int, day_index: int) -> float:
        base = self.demo.skill_accuracy.get(self.code[skill_id], 0.6)
        base += self.p.trend * day_index / self.total_days
        base -= 0.06 * (difficulty - 2)
        return min(0.98, max(0.05, base))

    def _choose(self, options: list[QuestionOption], correct: bool, skill_id: int):
        right = next(o for o in options if o.is_correct)
        wrong = [o for o in options if not o.is_correct]
        if correct:
            return right
        if self.code[skill_id] in self.demo.misconception and self.rng.random() < 0.8:
            return wrong[0]
        return self.rng.choice(wrong)

    def _answer(self, user, sid, q, t, day_index, second_half=False):
        self.answered[q.skill_id] = self.answered.get(q.skill_id, 0) + 1
        return super()._answer(user, sid, q, t, day_index, second_half)

    def run_day(self, user: User, day: date, day_index: int) -> None:
        hour = self.rng.randint(*self.p.hours)
        t = datetime.combine(day, time(hour, self.rng.randint(0, 50)), tzinfo=self.tz)
        t = t.astimezone(UTC)
        days_left = self.p.days[0] - day_index
        for _ in range(self.rng.randint(*self.p.sessions_per_day)):
            done = self._completed(user)
            todo = [x for x in self.lessons if x.id not in done]
            # Rải đều bài mới cho kịp học hết N bài trước hôm nay
            need_new = todo and (
                not done or self.rng.random() < len(todo) / max(days_left, 1) + 0.2
            )
            if need_new:
                lesson = todo[0]
                t = self.study_lesson(user, lesson, t)
                # Xem video chưa đủ nên chưa được tính hoàn thành: đánh dấu tay như người thật
                if lesson.id not in self._completed(user):
                    learning.record_lesson_events(
                        self.db, user, lesson.id, [LessonEventIn(type="complete", at=t)], now=t
                    )
                body = StartSessionIn(
                    course_id=self.course.id, mode="lesson_exercise", lesson_id=lesson.id
                )
            else:
                studied = [
                    sid for x in self.lessons if x.id in done for sid in self.lesson_skills[x.id]
                ] or [self.skills[0].id]
                # Ưu tiên kỹ năng ít câu nhất, để kỹ năng nào cũng đủ dữ liệu
                studied.sort(key=lambda sid: (self.answered.get(sid, 0), self.rng.random()))
                skill_id = studied[0] if self.rng.random() < 0.6 else self.rng.choice(studied)
                body = StartSessionIn(
                    course_id=self.course.id,
                    mode="practice",
                    skill_id=skill_id,
                    size=self.p.session_size,
                )
            t = self.do_session(user, body, t, day_index)

    def run(self, user: User) -> None:
        # Như Simulator.run nhưng hôm qua luôn có học, để trang nào cũng có dữ liệu mới
        first, last = self.p.days
        for back in range(first, last - 1, -1):
            if back == 1 or self.rng.random() < self.p.study_chance:
                self.run_day(user, self.today - timedelta(days=back), first - back)

    def finish_remaining(self, user: User) -> None:
        """Hôm qua học bù các bài còn thiếu (nếu ngẫu nhiên chưa kịp học hết)."""
        day = self.today - timedelta(days=1)
        t = datetime.combine(day, time(self.p.hours[1], 30), tzinfo=self.tz).astimezone(UTC)
        for lesson in self.lessons:
            if lesson.id in self._completed(user):
                continue
            t = self.study_lesson(user, lesson, t)
            body = StartSessionIn(
                course_id=self.course.id, mode="lesson_exercise", lesson_id=lesson.id
            )
            t = self.do_session(user, body, t, self.total_days)


def create(db, today: date, seed: int) -> list[tuple[Demo, User]]:
    tz = ZoneInfo(settings.APP_TIMEZONE)
    course = db.scalar(select(Course).where(Course.code == COURSE))
    if course is None:
        raise SystemExit(f"Chưa có khóa '{COURSE}'. Chạy python -m scripts.seed trước.")
    emails = [d.email for d in DEMOS]
    # Chỉ xoá đúng các tài khoản demo; mọi bảng nối users.id đều ON DELETE CASCADE
    db.execute(delete(User).where(User.email.in_(emails)))
    db.commit()

    # Không xếp việc AI trong lúc dựng lịch sử (backend đang chạy sẽ nhận ngay và chiếm máy AI)
    real_enqueue = practice.enqueue_safely
    practice.enqueue_safely = lambda *a, **k: None
    out = []
    try:
        for demo in DEMOS:
            p = demo.persona
            user = User(
                email=demo.email,
                password_hash=hash_password(PASSWORD),
                full_name=demo.name,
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
            sim = DemoSimulator(db, course, demo, today, seed)
            sim.run(user)
            sim.finish_remaining(user)
            out.append((demo, user))
    finally:
        practice.enqueue_safely = real_enqueue
    db.execute(
        delete(AiRun).where(AiRun.user_id.in_([u.id for _, u in out]), AiRun.status == "queued")
    )
    db.commit()
    return out


def report(db, users: list[User], course: Course) -> None:
    for user in users:
        prof = build_profile(db, user.id, course.id)
        b = prof["behavior"]
        print(f"\n{user.email}  ({user.full_name})  mật khẩu {PASSWORD}")
        print(
            f"  đoán mò {b.get('rapid_guess_rate')}  giây/câu {b.get('median_answer_sec')}"
            f"  bỏ dở {b.get('abandon_rate_30d')}"
        )
        for s in prof["skills"]:
            if s["answers"]:
                print(f"  {s['skill']:18} đúng {s['correct_rate']}  ({s['answers']} câu)")


def queue_ai(db, users: list[User], course: Course) -> None:
    for user in users:
        for task in AI_ORDER:
            run = enqueue(db, user.id, course.id, task, "user_click")
            db.commit()
            print(f"  {user.email:24} {task:9} {'đã xếp' if run else 'đang chờ sẵn'}")
    print("Backend đang chạy sẽ lần lượt xử lý. Xem tiến độ: --status")


def status(db, users: list[User], course: Course) -> None:
    for user in users:
        for task in AI_ORDER:
            run = db.scalar(
                select(AiRun)
                .where(AiRun.user_id == user.id, AiRun.course_id == course.id, AiRun.task == task)
                .order_by(AiRun.id.desc())
                .limit(1)
            )
            if run is None:
                print(f"  {user.email:24} {task:9} chưa có")
                continue
            sec = f"{run.latency_ms / 1000:.0f}s" if run.latency_ms else ""
            host = (run.output or {}).get("host", "") if isinstance(run.output, dict) else ""
            print(f"  {user.email:24} {task:9} {run.status:9} {run.model or ''} {host} {sec}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--seed", type=int, default=11)
    parser.add_argument("--ai", action="store_true", help="chỉ xếp việc AI cho 2 tài khoản")
    parser.add_argument("--status", action="store_true", help="chỉ xem trạng thái việc AI")
    args = parser.parse_args()
    tz = ZoneInfo(settings.APP_TIMEZONE)
    with SessionLocal() as db:
        course = db.scalar(select(Course).where(Course.code == COURSE))
        if args.ai or args.status:
            users = db.scalars(select(User).where(User.email.in_([d.email for d in DEMOS]))).all()
            if len(users) != len(DEMOS):
                raise SystemExit(
                    "Chưa có tài khoản demo: chạy python -m scripts.demo_accounts trước."
                )
            (queue_ai if args.ai else status)(db, list(users), course)
            return
        created = create(db, datetime.now(tz).date(), args.seed)
        print(f"Đã tạo {len(created)} tài khoản demo cho khóa {COURSE}:")
        report(db, [u for _, u in created], course)


if __name__ == "__main__":
    main()
