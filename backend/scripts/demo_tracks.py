"""Tạo 3 tài khoản demo cho phần Định hướng đa môn (Tầng 1), có lịch sử học thật.

Chạy từ thư mục backend/ (sau khi đã nạp dữ liệu bằng scripts.seed):

    python -m scripts.demo_tracks            # tạo (hoặc tạo lại) 3 tài khoản
    python -m scripts.demo_tracks --ai       # xếp việc AI từng khóa (hành vi → năng lực → lộ trình)
    python -m scripts.demo_tracks --advice   # làm nóng lời khuyên AI cấp ngành (gọi model ngay)
    python -m scripts.demo_tracks --status   # xem ma trận và việc AI của 3 tài khoản

Ba tài khoản (mật khẩu demo12345):

- demo-moi@example.com      Tân sinh viên chọn Công nghệ phần mềm, chưa học gì: CMP1074 ở Vòng 1,
  các môn sau bị chặn tiên quyết.
- demo-httt@example.com     Chọn Hệ thống thông tin; đã học vững CMP1074 và COS120, đang học dở
  COS135 (SQL) với thói quen đoán mò và yếu JOIN, gộp nhóm: COS135 vào Vòng 1, cố vấn cảnh báo
  trước khi mở COS136.
- demo-backend@example.com  Chọn Backend Developer; đã vững CMP1074, COS120, COS135: CMP175 và
  COS136 vào Vòng 1, dùng để demo đổi vai trò.

"Đã vững" ở đây là học thật (bài + bài tập + luyện tập, tỉ lệ đúng cao), không phải tự đánh dấu.
Ma trận đọc được ngay cả khi chưa chạy AI (tính tạm theo tỉ lệ đúng); chạy --ai thì có thêm đánh
giá năng lực, nhận định hành vi và lộ trình tuần như ở tầng học sâu. Chỉ đụng tới 3 tài khoản này.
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
from app.models.content import Course
from app.models.track import Track, UserTrack
from app.models.user import Enrollment, User
from app.modules.ai.queue import enqueue
from app.modules.learning import service as learning
from app.modules.learning.schemas import GoalIn
from app.modules.practice import service as practice
from app.modules.track import advisor
from app.modules.track.service import build_matrix
from scripts.demo_accounts import AI_ORDER, Demo, DemoSimulator, _persona

PASSWORD = "demo12345"


@dataclass(frozen=True)
class Study:
    """Một khóa đã/đang học: khoảng ngày học (lùi về trước), tỉ lệ đúng, số bài đã học."""

    course: str
    days: tuple[int, int]
    accuracy: dict[str, float]
    lessons: int | None = None  # None: học hết
    style: str = "steady"  # steady: học đều; guessing: hay đoán mò, làm vội
    goal: tuple[int, int, int] | None = None  # % mục tiêu, số ngày tới kỳ thi, phút mỗi ngày


@dataclass(frozen=True)
class Account:
    email: str
    name: str
    track: str
    studies: tuple[Study, ...] = ()


def _all(codes: list[str], value: float) -> dict[str, float]:
    return dict.fromkeys(codes, value)


CMP1074 = ["prog_vars", "prog_flow", "prog_func"]
COS120 = ["dsa_complexity", "dsa_linear", "dsa_search_tree"]
SQL = [
    "sql_select",
    "sql_where",
    "sql_expressions",
    "sql_aggregate",
    "sql_inner_join",
    "sql_outer_join",
    "sql_set_ops",
    "sql_subquery",
    "sql_cte",
    "sql_window",
    "sql_dml",
    "sql_ddl_constraints",
]

ACCOUNTS = (
    Account("demo-moi@example.com", "Lê Hoàng Mới", "cnpm"),
    Account(
        "demo-httt@example.com",
        "Phạm Thu Hà",
        "httt",
        (
            Study("cmp1074", (38, 27), _all(CMP1074, 0.95)),
            Study("cos120", (26, 15), _all(COS120, 0.93)),
            Study(
                "sql",
                (13, 1),
                {
                    "sql_select": 0.85,
                    "sql_where": 0.8,
                    "sql_expressions": 0.72,
                    "sql_aggregate": 0.48,
                    "sql_inner_join": 0.38,
                    "sql_outer_join": 0.42,
                },
                lessons=6,
                style="guessing",
                goal=(80, 30, 40),
            ),
        ),
    ),
    Account(
        "demo-backend@example.com",
        "Võ Minh Khang",
        "backend",
        (
            Study("cmp1074", (50, 39), _all(CMP1074, 0.96)),
            Study("cos120", (38, 27), _all(COS120, 0.94)),
            Study("sql", (25, 2), _all(SQL, 0.88), goal=(85, 40, 40)),
        ),
    ),
)


def _demo(account: Account, study: Study) -> Demo:
    key = f"{account.email.split('@')[0]}-{study.course}"
    common = {"days": study.days, "study_chance": 0.9, "session_size": 6}
    if study.style == "guessing":
        persona = _persona(
            key,
            "Hay đoán mò, làm vội",
            sessions_per_day=(1, 3),
            hours=(21, 23),
            answer_sec=(6, 15),
            rapid_rate=0.3,
            skip_rate=0.05,
            abandon_rate=0.15,
            focus_lost_rate=0.12,
            watch_ratio=(0.4, 0.8),
            **common,
        )
    else:
        persona = _persona(
            key,
            "Học đều, vững",
            sessions_per_day=(1, 2),
            hours=(19, 21),
            answer_sec=(14, 30),
            rapid_rate=0.02,
            abandon_rate=0.03,
            watch_ratio=(0.93, 1.0),
            trend=0.04,
            **common,
        )
    if study.goal:
        persona = replace(persona, goal=study.goal)
    return Demo(
        email=account.email,
        name=account.name,
        persona=persona,
        skill_accuracy=study.accuracy,
        lessons=study.lessons if study.lessons is not None else 999,
    )


def create(db, today: date, seed: int) -> list[User]:
    tz = ZoneInfo(settings.APP_TIMEZONE)
    courses = {c.code: c for c in db.scalars(select(Course))}
    tracks = {t.code: t for t in db.scalars(select(Track))}
    need = {s.course for a in ACCOUNTS for s in a.studies}
    missing = sorted((need - set(courses)) | ({a.track for a in ACCOUNTS} - set(tracks)))
    if missing:
        raise SystemExit(f"Thiếu khóa/mục tiêu {missing}. Chạy python -m scripts.seed trước.")

    db.execute(delete(User).where(User.email.in_([a.email for a in ACCOUNTS])))
    db.commit()

    # Không xếp việc AI trong lúc dựng lịch sử (backend đang chạy sẽ nhận ngay và chiếm máy AI)
    real_enqueue = practice.enqueue_safely
    practice.enqueue_safely = lambda *a, **k: None
    users = []
    try:
        for account in ACCOUNTS:
            user = User(
                email=account.email,
                password_hash=hash_password(PASSWORD),
                full_name=account.name,
                role="learner",
            )
            db.add(user)
            db.flush()
            db.add(UserTrack(user_id=user.id, track_id=tracks[account.track].id))
            db.commit()
            for study in account.studies:
                course = courses[study.course]
                start = datetime.combine(today - timedelta(days=study.days[0]), time(8), tzinfo=tz)
                db.add(Enrollment(user_id=user.id, course_id=course.id, enrolled_at=start))
                db.commit()
                if study.goal:
                    target, days_to_exam, minutes = study.goal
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
                sim = DemoSimulator(db, course, _demo(account, study), today, seed)
                sim.run(user)
                if study.lessons is None:
                    _finish_all(sim, user, study, tz)
            users.append(user)
    finally:
        practice.enqueue_safely = real_enqueue
    db.execute(
        delete(AiRun).where(AiRun.user_id.in_([u.id for u in users]), AiRun.status == "queued")
    )
    db.commit()
    return users


def _finish_all(sim: DemoSimulator, user: User, study: Study, tz: ZoneInfo) -> None:
    """Học bù bài còn thiếu vào ngày cuối của khoảng học (không dồn về hôm qua)."""
    from app.modules.practice.schemas import StartSessionIn

    day = sim.today - timedelta(days=study.days[1])
    t = datetime.combine(day, time(20, 30), tzinfo=tz).astimezone(UTC)
    for lesson in sim.lessons:
        if lesson.id in sim._completed(user):
            continue
        t = sim.study_lesson(user, lesson, t)
        body = StartSessionIn(course_id=sim.course.id, mode="lesson_exercise", lesson_id=lesson.id)
        t = sim.do_session(user, body, t, sim.total_days)


def _users(db) -> list[User]:
    users = db.scalars(select(User).where(User.email.in_([a.email for a in ACCOUNTS]))).all()
    if len(users) != len(ACCOUNTS):
        raise SystemExit("Chưa có tài khoản demo: chạy python -m scripts.demo_tracks trước.")
    order = [a.email for a in ACCOUNTS]
    return sorted(users, key=lambda u: order.index(u.email))


def report(db, users: list[User]) -> None:
    for user in users:
        out = build_matrix(db, user).out
        print(f"\n{user.email}  ({user.full_name})  mật khẩu {PASSWORD}  · {out.track.title}")
        for n in out.nodes:
            print(
                f"  {n.subject_code:8} {n.ring:9} {n.readiness:11} vững {n.mastery_ratio:.2f}"
                f"  bài {n.completed_lessons}/{n.total_lessons}"
            )


def queue_ai(db, users: list[User]) -> None:
    courses = {c.code: c for c in db.scalars(select(Course))}
    by_email = {a.email: a for a in ACCOUNTS}
    for user in users:
        for study in by_email[user.email].studies:
            for task in AI_ORDER:
                if task == "plan" and not study.goal:
                    continue  # lộ trình tuần chỉ cho khóa đang học
                run = enqueue(db, user.id, courses[study.course].id, task, "user_click")
                db.commit()
                print(
                    f"  {user.email:26} {study.course:8} {task:9} {'đã xếp' if run else 'chờ sẵn'}"
                )
    print("Backend đang chạy (AI_WORKER bật) sẽ lần lượt xử lý. Xem tiến độ: --status")


def warm_advice(db, users: list[User]) -> None:
    """Gọi AI cố vấn cấp ngành cho mục tiêu chính của từng tài khoản (chạy ngay, có thể lâu)."""
    for user in users:
        reason, job = advisor.request_refresh(db, user, None)
        if job is None:
            print(f"  {user.email:26} {reason}")
            continue
        started = datetime.now(UTC)
        advisor.run_refresh(db.get_bind(), *job)
        sec = (datetime.now(UTC) - started).total_seconds()
        a = advisor.get_advice(db, user, None)
        flag = " (lỗi, dùng bản tổng hợp)" if a.ai_error else ""
        print(f"  {user.email:26} {a.source} {a.model or ''} {sec:.0f}s{flag}: {a.headline}")


def status(db, users: list[User]) -> None:
    report(db, users)
    print()
    for user in users:
        runs = db.scalars(select(AiRun).where(AiRun.user_id == user.id).order_by(AiRun.id)).all()
        done = sum(r.status in ("ok", "fixed") for r in runs)
        pending = sum(r.status in ("queued", "running") for r in runs)
        print(f"  {user.email:26} việc AI: {done} xong, {pending} đang chờ/chạy, {len(runs)} tổng")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--ai", action="store_true", help="xếp việc AI từng khóa")
    parser.add_argument("--advice", action="store_true", help="làm nóng lời khuyên AI cấp ngành")
    parser.add_argument("--status", action="store_true", help="xem ma trận và việc AI")
    args = parser.parse_args()
    tz = ZoneInfo(settings.APP_TIMEZONE)
    with SessionLocal() as db:
        if args.ai or args.advice or args.status:
            users = _users(db)
            if args.ai:
                queue_ai(db, users)
            if args.advice:
                warm_advice(db, users)
            if args.status:
                status(db, users)
            return
        users = create(db, datetime.now(tz).date(), args.seed)
        print(f"Đã tạo {len(users)} tài khoản demo Định hướng:")
        report(db, users)


if __name__ == "__main__":
    main()
