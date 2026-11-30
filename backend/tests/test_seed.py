"""Dữ liệu khóa học trong data/courses và script nạp scripts/seed.py."""

import json
import shutil
from pathlib import Path

import pytest
from sqlalchemy import func, select

from app.models.content import (
    Course,
    Lesson,
    LessonSkill,
    Question,
    QuestionOption,
    Skill,
    SkillPrerequisite,
    Unit,
)
from app.models.user import Enrollment, User
from app.modules.ai.thresholds import DEFAULT_THRESHOLDS, thresholds_for
from app.modules.content.course_config import parse_course_config
from scripts import seed
from tests.support.big_course import write_big_course

SHORT_COURSES = ("cmp1074", "cos120", "cos136", "cmp175", "cmp172", "cmp174")


def test_data_files_are_valid():
    courses = seed.load_all()
    codes = {c.course["code"]: c for c in courses}
    expected = {
        "toeic": (5, 16, 16, 336),
        "sql": (5, 12, 12, 240),
        # 6 khóa gọn theo sơ đồ môn HUTECH (Tầng 1 định hướng): 2 chương, 3 bài, 3 kỹ năng, 18 câu
        **{code: (2, 3, 3, 18) for code in SHORT_COURSES},
    }
    assert set(codes) == set(expected)
    for code, c in codes.items():
        got = (
            len(c.units),
            sum(len(u["lessons"]) for u in c.units),
            len(c.skills),
            len(c.questions),
        )
        assert got == expected[code], code
        # Mỗi bài có bài tập trong bài, mỗi kỹ năng có câu ở đủ 3 mức độ khó
        lesson_codes = {lesson["code"] for u in c.units for lesson in u["lessons"]}
        assert {q["lesson"] for q in c.questions if q.get("lesson")} == lesson_codes
        for s in c.skills:
            levels = {q["difficulty"] for q in c.questions if q["skill"] == s["code"]}
            assert levels == {1, 2, 3}, s["code"]


def test_seed_writes_courses_and_demo_users(db):
    seed.seed(db)

    assert db.scalar(select(func.count()).select_from(Course)) == 8
    assert db.scalar(select(func.count()).select_from(Unit)) == 22
    assert db.scalar(select(func.count()).select_from(Lesson)) == 46
    assert db.scalar(select(func.count()).select_from(Question)) == 684
    assert db.scalar(select(func.count()).select_from(QuestionOption)) == 2736
    assert db.scalar(select(func.count()).select_from(LessonSkill)) == 46
    # Mỗi câu đúng một phương án đúng, phương án nào cũng có lý do
    per_question = db.execute(
        select(QuestionOption.question_id, func.count())
        .where(QuestionOption.is_correct)
        .group_by(QuestionOption.question_id)
    ).all()
    assert len(per_question) == 684 and all(n == 1 for _, n in per_question)
    assert db.scalar(select(func.count()).where(QuestionOption.rationale == "")) == 0

    sql = db.scalar(select(Course).where(Course.code == "sql"))
    prereqs = db.execute(
        select(Skill.code, SkillPrerequisite.prerequisite_id)
        .join(SkillPrerequisite, SkillPrerequisite.skill_id == Skill.id)
        .where(Skill.course_id == sql.id)
    ).all()
    assert len(prereqs) == 15

    users = {u.email: u for u in db.scalars(select(User)).all()}
    assert users["giangvien@example.com"].role == "teacher"
    assert users["hocvien@example.com"].role == "learner"
    roles = db.execute(
        select(User.email, Enrollment.role).join(Enrollment, Enrollment.user_id == User.id)
    ).all()
    # Mỗi tài khoản mẫu được ghi danh vào cả 8 khóa
    assert (
        sorted(roles)
        == [("giangvien@example.com", "teacher")] * 8 + [("hocvien@example.com", "learner")] * 8
    )


def test_seed_twice_creates_no_duplicates(db):
    seed.seed(db)
    first = {
        m.__tablename__: db.scalar(select(func.count()).select_from(m))
        for m in (Course, Unit, Lesson, Question, QuestionOption, User, Enrollment)
    }
    seed.seed(db)
    second = {
        m.__tablename__: db.scalar(select(func.count()).select_from(m))
        for m in (Course, Unit, Lesson, Question, QuestionOption, User, Enrollment)
    }
    assert first == second


@pytest.fixture
def data_copy(tmp_path: Path) -> Path:
    target = tmp_path / "courses"
    shutil.copytree(seed.DATA_DIR, target)
    return target


def _edit(path: Path, fn) -> None:
    data = json.loads(path.read_text(encoding="utf-8"))
    path.write_text(json.dumps(fn(data), ensure_ascii=False), encoding="utf-8")


def test_removed_question_and_lesson_are_hidden_not_deleted(db, data_copy):
    seed.seed(db, data_copy, demo_users=False)
    sql_dir = data_copy / "sql"

    def drop_where_lesson(units):
        units[0]["lessons"] = [
            lesson for lesson in units[0]["lessons"] if lesson["code"] != "sql_where_01"
        ]
        return units

    _edit(sql_dir / "units.json", drop_where_lesson)
    _edit(
        sql_dir / "questions.json",
        lambda qs: [
            q for q in qs if q["code"] != "sql_sel_017" and q.get("lesson") != "sql_where_01"
        ],
    )
    seed.seed(db, data_copy, demo_users=False)

    assert db.scalar(select(Lesson.status).where(Lesson.code == "sql_where_01")) == "hidden"
    assert db.scalar(select(Question.status).where(Question.code == "sql_sel_017")) == "hidden"
    assert db.scalar(select(Question.status).where(Question.code == "sql_sel_016")) == "active"


@pytest.mark.parametrize(
    ("file", "change", "message"),
    [
        (
            "questions.json",
            lambda qs: [{**qs[0], "options": qs[0]["options"][:3]}, *qs[1:]],
            "đúng 4 phương án",
        ),
        (
            "questions.json",
            lambda qs: [
                {**qs[0], "options": [{**o, "correct": True} for o in qs[0]["options"]]},
                *qs[1:],
            ],
            "đúng một phương án đúng",
        ),
        (
            "questions.json",
            lambda qs: [
                {**qs[0], "options": [{**o, "rationale": ""} for o in qs[0]["options"]]},
                *qs[1:],
            ],
            "thiếu nội dung hoặc lý do",
        ),
        ("questions.json", lambda qs: [{**qs[0], "skill": "khong_co"}, *qs[1:]], "kỹ năng lạ"),
        ("questions.json", lambda qs: [*qs, qs[0]], "trùng mã"),
        (
            "skills.json",
            lambda ss: [{**ss[0], "prerequisites": ["sql_aggregate"]}, *ss[1:]],
            "vòng",
        ),
    ],
)
def test_invalid_data_is_rejected_before_writing(db, data_copy, file, change, message):
    _edit(data_copy / "sql" / file, change)
    with pytest.raises(ValueError, match=message):
        seed.seed(db, data_copy)
    assert db.scalar(select(func.count()).select_from(Course)) == 0


# --- Cấu hình theo khóa ------------------------------------------------------------------------

AI_BLOCK = {
    "subject": "luyện thi TOEIC Part 5",
    "rapid_guess_ms": 2000,
    "behavior_thresholds": {"slow_sec": 75},
    "errors": {"wrong_pos": "Nhầm từ loại"},
}


def test_current_courses_declare_ai_config_and_empty_uses_defaults(db, tmp_path):
    seed.seed(db, demo_users=False)
    by_code = {c.code: c for c in db.scalars(select(Course))}
    assert set(by_code) == {"toeic", "sql", *SHORT_COURSES}

    toeic_ai = parse_course_config(by_code["toeic"].config).ai
    assert toeic_ai.subject and len(toeic_ai.errors) == 20
    t_toeic = thresholds_for(toeic_ai)
    assert (t_toeic.rush_sec, t_toeic.slow_sec) == (12, 45)
    assert t_toeic.cram_share == DEFAULT_THRESHOLDS.cram_share

    sql_ai = parse_course_config(by_code["sql"].config).ai
    assert sql_ai.subject and len(sql_ai.errors) == 16
    t_sql = thresholds_for(sql_ai)
    assert (t_sql.rush_sec, t_sql.slow_sec) == (15, 60)
    assert t_sql.cram_share == DEFAULT_THRESHOLDS.cram_share

    # Mọi phương án sai trong hai khóa chính thức đều đã gắn error_code
    uncoded_wrong = db.scalar(
        select(func.count())
        .select_from(QuestionOption)
        .where(QuestionOption.is_correct.is_(False), QuestionOption.error_code.is_(None))
    )
    assert uncoded_wrong == 0

    # Khóa không khai báo khối ai thì dùng cấu hình mặc định
    write_big_course(tmp_path)
    seed.seed(db, tmp_path, demo_users=False)
    plain = db.scalar(select(Course).where(Course.code == "lon"))
    assert plain.config == {}
    assert thresholds_for(parse_course_config(plain.config).ai) == DEFAULT_THRESHOLDS


def test_big_course_with_config_loads_without_code_changes(db, tmp_path):
    write_big_course(tmp_path, ai=AI_BLOCK)
    seed.seed(db, tmp_path)
    course = db.scalar(select(Course).where(Course.code == "lon"))
    assert course.config == {"ai": AI_BLOCK}
    t = thresholds_for(parse_course_config(course.config).ai)
    assert (t.slow_sec, t.rush_sec) == (75, DEFAULT_THRESHOLDS.rush_sec)
    coded = db.scalar(
        select(func.count())
        .select_from(QuestionOption)
        .where(QuestionOption.error_code.is_not(None))
    )
    assert coded == 360
    # Bỏ khai báo rồi nạp lại thì trở về mặc định
    _edit(tmp_path / "lon" / "course.json", lambda c: {k: c[k] for k in c if k != "ai"})
    _edit(
        tmp_path / "lon" / "questions.json",
        lambda qs: [
            {**q, "options": [{k: o[k] for k in o if k != "error_code"} for o in q["options"]]}
            for q in qs
        ],
    )
    seed.seed(db, tmp_path)
    db.expire_all()
    assert db.scalar(select(Course.config).where(Course.code == "lon")) == {}


@pytest.mark.parametrize(
    ("ai", "message"),
    [
        ({"subjct": "gõ sai"}, "ai.subjct"),
        ({"behavior_thresholds": {"slow_secs": 70}}, "slow_secs"),
        ({"behavior_thresholds": {"rapid_guess_rate": 3}}, "rapid_guess_rate"),
        ({"rapid_guess_ms": 5}, "rapid_guess_ms"),
        ({"errors": {"Mã Sai": "x"}}, "errors"),
        ("không phải khối", "ai"),
    ],
)
def test_wrong_config_is_rejected(db, tmp_path, ai, message):
    write_big_course(tmp_path)
    _edit(tmp_path / "lon" / "course.json", lambda c: {**c, "ai": ai})
    with pytest.raises(ValueError, match=message):
        seed.seed(db, tmp_path)
    assert db.scalar(select(func.count()).select_from(Course)) == 0


@pytest.mark.parametrize(("option", "message"), [(1, "error_code lạ"), (0, "phương án đúng")])
def test_wrong_error_code_is_rejected(db, tmp_path, option, message):
    write_big_course(tmp_path, ai=AI_BLOCK)

    def change(qs):
        qs[0]["options"][option]["error_code"] = "khong_co" if option else "wrong_pos"
        return qs

    _edit(tmp_path / "lon" / "questions.json", change)
    with pytest.raises(ValueError, match=message):
        seed.seed(db, tmp_path)


def test_broken_config_in_database_falls_back_to_default():
    assert parse_course_config({"ai": {"la": 1}}) == parse_course_config(None)
