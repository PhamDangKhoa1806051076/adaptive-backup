"""Nạp nội dung các khóa học trong data/courses/ và tài khoản mẫu vào database.

Chạy từ thư mục backend/:

    python -m scripts.seed

Mỗi thư mục con của data/courses/ có course.json là một khóa (xem data/courses/README.md).
Toàn bộ dữ liệu được kiểm tra trước khi ghi; gặp lỗi thì dừng và báo mã gây lỗi.

Chạy lại nhiều lần không sinh bản ghi trùng: tìm theo mã (code) rồi tạo mới hoặc cập nhật.
Bài và câu hỏi có trong database nhưng đã bị xoá khỏi file thì bị ẩn (status = hidden) chứ
không xoá, vì có thể đã có lượt học tham chiếu tới. Muốn xoá sạch rồi nạp lại từ đầu, dùng
python -m scripts.reset_db.
"""

import argparse
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.core.security import hash_password
from app.models.content import (
    COURSE_STATUSES,
    OPTION_LABELS,
    VIDEO_PROVIDERS,
    Course,
    Lesson,
    LessonSkill,
    Passage,
    Question,
    QuestionOption,
    Skill,
    SkillPrerequisite,
    Unit,
)
from app.models.user import Enrollment, User
from app.modules.content.course_config import CourseConfig

DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "courses"
CODE_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")

# Tài khoản mẫu cho môi trường phát triển. Giảng viên được ghi danh vào mọi khóa với vai trò
# teacher, học viên mẫu được ghi danh làm learner.
DEMO_USERS = (
    {
        "email": "giangvien@example.com",
        "password": "giangvien123",
        "full_name": "Giảng viên mẫu",
        "role": "teacher",
    },
    {
        "email": "hocvien@example.com",
        "password": "hocvien123",
        "full_name": "Học viên mẫu",
        "role": "learner",
    },
)


@dataclass
class CourseData:
    dir: Path
    course: dict[str, Any]
    skills: list[dict[str, Any]]
    units: list[dict[str, Any]]
    questions: list[dict[str, Any]]
    passages: list[dict[str, Any]] = field(default_factory=list)
    bodies: dict[str, str] = field(default_factory=dict)  # mã bài → markdown
    config: dict[str, Any] = field(default_factory=dict)  # khối ai trong course.json


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _check_code(code: Any, where: str) -> None:
    if not isinstance(code, str) or not CODE_RE.match(code) or len(code) > 50:
        raise ValueError(f"{where}: mã '{code}' không hợp lệ (chữ thường, số, _, -; tối đa 50)")


def _unique(codes: list[str], what: str) -> None:
    seen: set[str] = set()
    for code in codes:
        if code in seen:
            raise ValueError(f"{what} trùng mã: {code}")
        seen.add(code)


def load_course(course_dir: Path) -> CourseData:
    """Đọc và kiểm tra một khóa. Lỗi thì ném ValueError kèm mã gây lỗi."""
    name = course_dir.name
    passages_file = course_dir / "passages.json"
    data = CourseData(
        dir=course_dir,
        course=_load_json(course_dir / "course.json"),
        skills=_load_json(course_dir / "skills.json"),
        units=_load_json(course_dir / "units.json"),
        questions=_load_json(course_dir / "questions.json"),
        passages=_load_json(passages_file) if passages_file.exists() else [],
    )
    c = data.course
    _check_code(c.get("code"), f"{name}/course.json")
    if not c.get("title"):
        raise ValueError(f"{name}: khóa thiếu title")
    if c.get("status", "published") not in COURSE_STATUSES:
        raise ValueError(f"{name}: status phải là một trong {COURSE_STATUSES}")

    data.config = _course_config(name, c)
    error_codes = set(data.config.get("ai", {}).get("errors", {}))

    skill_codes = [s.get("code") for s in data.skills]
    for code in skill_codes:
        _check_code(code, f"{name}/skills.json")
    _unique(skill_codes, f"{name}: kỹ năng")
    _check_prerequisites(name, data.skills)

    passage_codes = [p.get("code") for p in data.passages]
    for p in data.passages:
        _check_code(p.get("code"), f"{name}/passages.json")
        if not p.get("content", "").strip():
            raise ValueError(f"{name}: đoạn văn {p['code']} trống")
    _unique(passage_codes, f"{name}: đoạn văn")

    unit_codes = [u.get("code") for u in data.units]
    for code in unit_codes:
        _check_code(code, f"{name}/units.json")
    _unique(unit_codes, f"{name}: chương")
    lesson_codes: list[str] = []
    for unit in data.units:
        if not unit.get("title") or not unit.get("lessons"):
            raise ValueError(f"{name}: chương {unit['code']} thiếu title hoặc chưa có bài")
        for lesson in unit["lessons"]:
            code = lesson.get("code")
            _check_code(code, f"{name}: bài trong chương {unit['code']}")
            lesson_codes.append(code)
            _check_lesson(name, lesson, set(skill_codes))
            body_file = course_dir / "lessons" / f"{code}.md"
            if not body_file.exists() or not body_file.read_text(encoding="utf-8").strip():
                raise ValueError(f"{name}: thiếu hoặc trống lessons/{code}.md")
            data.bodies[code] = body_file.read_text(encoding="utf-8").strip() + "\n"
    _unique(lesson_codes, f"{name}: bài")

    for q in data.questions:
        _check_question(name, q, set(skill_codes), set(lesson_codes), set(passage_codes))
        _check_error_codes(name, q, error_codes)
    _unique([q["code"] for q in data.questions], f"{name}: câu hỏi")
    return data


def _course_config(name: str, course: dict[str, Any]) -> dict[str, Any]:
    """Khối `ai` tùy chọn trong course.json, đã kiểm; không khai báo thì {}."""
    if "ai" not in course:
        return {}
    try:
        config = CourseConfig.model_validate({"ai": course["ai"]})
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(map(str, first["loc"]))
        raise ValueError(
            f"{name}/course.json: cấu hình {where} không hợp lệ ({first['msg']})"
        ) from e
    return config.model_dump(exclude_unset=True)


def _check_error_codes(name: str, q: dict[str, Any], error_codes: set[str]) -> None:
    for o in q["options"]:
        code = o.get("error_code")
        if code is None:
            continue
        if o.get("correct"):
            raise ValueError(f"{name}: câu {q['code']} gắn error_code cho phương án đúng")
        if code not in error_codes:
            raise ValueError(f"{name}: câu {q['code']} có error_code lạ '{code}'")


def _check_prerequisites(name: str, skills: list[dict[str, Any]]) -> None:
    codes = {s["code"] for s in skills}
    graph = {s["code"]: list(s.get("prerequisites", [])) for s in skills}
    for code, prereqs in graph.items():
        for p in prereqs:
            if p == code:
                raise ValueError(f"{name}: kỹ năng {code} tự làm tiên quyết của chính nó")
            if p not in codes:
                raise ValueError(f"{name}: kỹ năng {code} có tiên quyết lạ '{p}'")

    state: dict[str, int] = {}  # 1 = đang duyệt, 2 = xong

    def visit(code: str) -> None:
        if state.get(code) == 1:
            raise ValueError(f"{name}: sơ đồ kỹ năng có vòng tại {code}")
        if state.get(code) == 2:
            return
        state[code] = 1
        for p in graph[code]:
            visit(p)
        state[code] = 2

    for code in graph:
        visit(code)


def _check_lesson(name: str, lesson: dict[str, Any], skill_codes: set[str]) -> None:
    code = lesson["code"]
    if not lesson.get("title"):
        raise ValueError(f"{name}: bài {code} thiếu title")
    est = lesson.get("est_minutes")
    if not isinstance(est, int) or est <= 0:
        raise ValueError(f"{name}: bài {code} cần est_minutes là số nguyên dương")
    skills = lesson.get("skills") or []
    if not skills or any(s not in skill_codes for s in skills):
        raise ValueError(f"{name}: bài {code} phải gắn ít nhất một kỹ năng có trong skills.json")
    video = lesson.get("video")
    if video is not None:
        if video.get("provider") not in VIDEO_PROVIDERS:
            raise ValueError(f"{name}: bài {code} có video provider lạ")
        if not YOUTUBE_ID_RE.match(video.get("id", "")):
            raise ValueError(f"{name}: bài {code} có mã YouTube không hợp lệ")
        if not video.get("source") or not isinstance(video.get("duration_sec"), int):
            raise ValueError(f"{name}: bài {code} thiếu nguồn hoặc thời lượng video")
        if video["duration_sec"] <= 0:
            raise ValueError(f"{name}: bài {code} có thời lượng video không hợp lệ")


def _check_question(
    name: str,
    q: dict[str, Any],
    skill_codes: set[str],
    lesson_codes: set[str],
    passage_codes: set[str],
) -> None:
    code = q.get("code")
    _check_code(code, f"{name}/questions.json")
    if q.get("skill") not in skill_codes:
        raise ValueError(f"{name}: câu {code} gắn kỹ năng lạ '{q.get('skill')}'")
    if q.get("lesson") is not None and q["lesson"] not in lesson_codes:
        raise ValueError(f"{name}: câu {code} gắn bài lạ '{q['lesson']}'")
    if q.get("passage") is not None and q["passage"] not in passage_codes:
        raise ValueError(f"{name}: câu {code} gắn đoạn văn lạ '{q['passage']}'")
    if q.get("difficulty") not in (1, 2, 3):
        raise ValueError(f"{name}: câu {code} cần difficulty 1–3")
    if not q.get("content", "").strip() or not q.get("explanation", "").strip():
        raise ValueError(f"{name}: câu {code} thiếu nội dung hoặc lời giải")
    options = q.get("options") or []
    if len(options) != len(OPTION_LABELS):
        raise ValueError(f"{name}: câu {code} cần đúng {len(OPTION_LABELS)} phương án")
    if sum(bool(o.get("correct")) for o in options) != 1:
        raise ValueError(f"{name}: câu {code} phải có đúng một phương án đúng")
    for o in options:
        if not str(o.get("text", "")).strip() or not str(o.get("rationale", "")).strip():
            raise ValueError(f"{name}: câu {code} có phương án thiếu nội dung hoặc lý do")


def load_all(data_dir: Path = DATA_DIR) -> list[CourseData]:
    dirs = sorted(d for d in data_dir.iterdir() if (d / "course.json").exists())
    if not dirs:
        raise ValueError(f"Không tìm thấy khóa nào trong {data_dir}")
    courses = [load_course(d) for d in dirs]
    # Mã bài và mã câu hỏi là duy nhất trên toàn hệ thống
    _unique([c.course["code"] for c in courses], "Khóa")
    _unique([code for c in courses for code in c.bodies], "Bài (giữa các khóa)")
    _unique([q["code"] for c in courses for q in c.questions], "Câu hỏi (giữa các khóa)")
    return courses


def _apply(obj: Any, values: dict[str, Any]) -> None:
    for key, value in values.items():
        if getattr(obj, key) != value:
            setattr(obj, key, value)


def _get_or_new(db: Session, model: type, **keys: Any) -> Any:
    obj = db.scalar(select(model).filter_by(**keys))
    if obj is None:
        obj = model(**keys)
        db.add(obj)
    return obj


def write_course(db: Session, data: CourseData) -> Course:
    c = data.course
    course = _get_or_new(db, Course, code=c["code"])
    _apply(
        course,
        {
            "title": c["title"],
            "description": c.get("description"),
            "status": c.get("status", "published"),
            "config": data.config,
        },
    )
    db.flush()

    skills: dict[str, Skill] = {}
    for pos, s in enumerate(data.skills, start=1):
        skill = _get_or_new(db, Skill, course_id=course.id, code=s["code"])
        _apply(skill, {"name": s["name"], "description": s.get("description"), "position": pos})
        skills[s["code"]] = skill
    db.flush()

    # Sơ đồ tiên quyết đồng bộ đúng như file
    skill_ids = [sk.id for sk in skills.values()]
    current = set(
        db.execute(
            select(SkillPrerequisite.skill_id, SkillPrerequisite.prerequisite_id).where(
                SkillPrerequisite.skill_id.in_(skill_ids)
            )
        ).all()
    )
    wanted = {
        (skills[s["code"]].id, skills[p].id)
        for s in data.skills
        for p in s.get("prerequisites", [])
    }
    for skill_id, prereq_id in current - wanted:
        db.delete(db.get(SkillPrerequisite, (skill_id, prereq_id)))
    for skill_id, prereq_id in wanted - current:
        db.add(SkillPrerequisite(skill_id=skill_id, prerequisite_id=prereq_id))

    passages: dict[str, Passage] = {}
    for p in data.passages:
        passage = _get_or_new(db, Passage, course_id=course.id, code=p["code"])
        _apply(passage, {"content": p["content"].strip()})
        passages[p["code"]] = passage

    # Chương và bài. Ẩn bài cũ trước để vị trí mới không đụng chỉ mục unique (chương, vị trí).
    unit_ids_before = db.scalars(select(Unit.id).where(Unit.course_id == course.id)).all()
    old_lessons = db.scalars(select(Lesson).where(Lesson.unit_id.in_(unit_ids_before))).all()
    for lesson in old_lessons:
        lesson.status = "hidden"
    # Đổi tạm vị trí chương để tránh trùng (khóa, vị trí) khi sắp lại
    for unit in db.scalars(select(Unit).where(Unit.course_id == course.id)).all():
        unit.position = unit.position + 1000
    db.flush()

    lessons: dict[str, Lesson] = {}
    for upos, u in enumerate(data.units, start=1):
        unit = _get_or_new(db, Unit, course_id=course.id, code=u["code"])
        _apply(unit, {"title": u["title"], "position": upos})
        db.flush()
        for lpos, item in enumerate(u["lessons"], start=1):
            lesson = db.scalar(select(Lesson).where(Lesson.code == item["code"]))
            if lesson is None:
                lesson = Lesson(code=item["code"])
                db.add(lesson)
            video = item.get("video") or {}
            _apply(
                lesson,
                {
                    "unit_id": unit.id,
                    "title": item["title"],
                    "position": lpos,
                    "body": data.bodies[item["code"]],
                    "est_minutes": item["est_minutes"],
                    "video_provider": video.get("provider"),
                    "video_id": video.get("id"),
                    "video_source": video.get("source"),
                    "duration_sec": video.get("duration_sec"),
                    "status": "active",
                },
            )
            db.flush()
            want = {skills[s].id for s in item["skills"]}
            have = set(
                db.scalars(select(LessonSkill.skill_id).where(LessonSkill.lesson_id == lesson.id))
            )
            for sid in have - want:
                db.delete(db.get(LessonSkill, (lesson.id, sid)))
            for sid in want - have:
                db.add(LessonSkill(lesson_id=lesson.id, skill_id=sid))
            lessons[item["code"]] = lesson
    db.flush()

    # Câu hỏi
    in_file = {q["code"] for q in data.questions}
    for old in db.scalars(select(Question).where(Question.course_id == course.id)).all():
        if old.code not in in_file:
            old.status = "hidden"
    for q in data.questions:
        question = db.scalar(select(Question).where(Question.code == q["code"]))
        if question is None:
            question = Question(code=q["code"])
            db.add(question)
        _apply(
            question,
            {
                "course_id": course.id,
                "skill_id": skills[q["skill"]].id,
                "lesson_id": lessons[q["lesson"]].id if q.get("lesson") else None,
                "passage_id": passages[q["passage"]].id if q.get("passage") else None,
                "type": "single_choice",
                "content": q["content"],
                "difficulty": q["difficulty"],
                "explanation": q["explanation"],
                "source": q.get("source", "manual"),
                "status": "active",
            },
        )
        db.flush()
        existing = {o.label: o for o in question.options}
        for label, o in zip(OPTION_LABELS, q["options"], strict=True):
            option = existing.get(label)
            if option is None:
                option = QuestionOption(question_id=question.id, label=label)
                db.add(option)
            _apply(
                option,
                {
                    "content": o["text"],
                    "is_correct": bool(o["correct"]),
                    "rationale": o["rationale"],
                    "error_code": o.get("error_code"),
                },
            )
    db.flush()
    return course


def write_demo_users(db: Session, courses: list[Course]) -> None:
    for u in DEMO_USERS:
        user = db.scalar(select(User).where(User.email == u["email"]))
        if user is None:
            user = User(
                email=u["email"],
                password_hash=hash_password(u["password"]),
                full_name=u["full_name"],
                role=u["role"],
            )
            db.add(user)
            db.flush()
        role = "teacher" if u["role"] == "teacher" else "learner"
        for course in courses:
            enrollment = _get_or_new(db, Enrollment, user_id=user.id, course_id=course.id)
            _apply(enrollment, {"role": role, "status": "active"})
    db.flush()


def seed(db: Session, data_dir: Path = DATA_DIR, demo_users: bool = True) -> list[Course]:
    """Kiểm tra toàn bộ dữ liệu rồi ghi trong một transaction."""
    all_data = load_all(data_dir)
    courses = [write_course(db, data) for data in all_data]
    if demo_users:
        write_demo_users(db, courses)
    db.commit()
    return courses


def summary(db: Session) -> str:
    lines = []
    for course in db.scalars(select(Course).order_by(Course.id)).all():
        units = db.scalars(select(Unit).where(Unit.course_id == course.id)).all()
        n_lessons = len(
            db.scalars(
                select(Lesson.id).where(
                    Lesson.unit_id.in_([u.id for u in units]), Lesson.status == "active"
                )
            ).all()
        )
        n_questions = len(
            db.scalars(
                select(Question.id).where(
                    Question.course_id == course.id, Question.status == "active"
                )
            ).all()
        )
        lines.append(
            f"  {course.code}: {len(units)} chương, {n_lessons} bài, {n_questions} câu hỏi"
        )
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    parser.add_argument("--no-demo-users", action="store_true", help="không tạo tài khoản mẫu")
    args = parser.parse_args()
    with SessionLocal() as db:
        seed(db, args.data_dir, demo_users=not args.no_demo_users)
        print("Đã nạp:")
        print(summary(db))
        if not args.no_demo_users:
            print("Tài khoản mẫu:")
            for u in DEMO_USERS:
                print(f"  {u['role']}: {u['email']} / {u['password']}")


if __name__ == "__main__":
    main()
