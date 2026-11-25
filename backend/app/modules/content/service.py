"""Đọc nội dung khóa học: khóa → chương → bài, kỹ năng và sơ đồ tiên quyết.

Chỉ trả khóa đã xuất bản (published) và nội dung đang dùng (active).
"""

from collections import defaultdict

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models.content import (
    Course,
    Lesson,
    LessonSkill,
    Question,
    Skill,
    SkillPrerequisite,
    Unit,
)
from app.modules.content.schemas import (
    CourseDetailOut,
    CourseOut,
    LessonBriefOut,
    LessonOut,
    SkillOut,
    UnitOut,
    VideoOut,
)


def _published_course(db: Session, course_id: int) -> Course | None:
    course = db.get(Course, course_id)
    if course is None or course.status != "published":
        return None
    return course


def _counts(db: Session) -> dict[int, tuple[int, int, int]]:
    """Số chương, bài, câu đang dùng theo từng khóa."""
    units = dict(db.execute(select(Unit.course_id, func.count()).group_by(Unit.course_id)).all())
    lessons = dict(
        db.execute(
            select(Unit.course_id, func.count(Lesson.id))
            .join(Lesson, Lesson.unit_id == Unit.id)
            .where(Lesson.status == "active")
            .group_by(Unit.course_id)
        ).all()
    )
    questions = dict(
        db.execute(
            select(Question.course_id, func.count())
            .where(Question.status == "active")
            .group_by(Question.course_id)
        ).all()
    )
    keys = set(units) | set(lessons) | set(questions)
    return {k: (units.get(k, 0), lessons.get(k, 0), questions.get(k, 0)) for k in keys}


def _course_out(course: Course, counts: tuple[int, int, int]) -> dict:
    return {
        "id": course.id,
        "code": course.code,
        "title": course.title,
        "description": course.description,
        "unit_count": counts[0],
        "lesson_count": counts[1],
        "question_count": counts[2],
    }


def list_courses(db: Session) -> list[CourseOut]:
    courses = db.scalars(
        select(Course).where(Course.status == "published").order_by(Course.id)
    ).all()
    counts = _counts(db)
    return [CourseOut(**_course_out(c, counts.get(c.id, (0, 0, 0)))) for c in courses]


def _lesson_skill_ids(db: Session, lesson_ids: list[int]) -> dict[int, list[int]]:
    out: dict[int, list[int]] = defaultdict(list)
    if not lesson_ids:
        return out
    rows = db.execute(
        select(LessonSkill.lesson_id, LessonSkill.skill_id)
        .join(Skill, Skill.id == LessonSkill.skill_id)
        .where(LessonSkill.lesson_id.in_(lesson_ids))
        .order_by(Skill.position)
    ).all()
    for lesson_id, skill_id in rows:
        out[lesson_id].append(skill_id)
    return out


def get_course(db: Session, course_id: int) -> CourseDetailOut | None:
    course = _published_course(db, course_id)
    if course is None:
        return None

    units = db.scalars(
        select(Unit).where(Unit.course_id == course_id).order_by(Unit.position)
    ).all()
    lessons = db.scalars(
        select(Lesson)
        .where(Lesson.unit_id.in_([u.id for u in units]), Lesson.status == "active")
        .order_by(Lesson.position)
    ).all()
    lesson_ids = [lesson.id for lesson in lessons]
    lesson_skills = _lesson_skill_ids(db, lesson_ids)
    exercise_counts = (
        dict(
            db.execute(
                select(Question.lesson_id, func.count())
                .where(Question.lesson_id.in_(lesson_ids), Question.status == "active")
                .group_by(Question.lesson_id)
            ).all()
        )
        if lesson_ids
        else {}
    )
    by_unit: dict[int, list[LessonBriefOut]] = defaultdict(list)
    for lesson in lessons:
        by_unit[lesson.unit_id].append(
            LessonBriefOut(
                id=lesson.id,
                code=lesson.code,
                title=lesson.title,
                position=lesson.position,
                est_minutes=lesson.est_minutes,
                has_video=lesson.video_id is not None,
                skill_ids=lesson_skills[lesson.id],
                exercise_count=exercise_counts.get(lesson.id, 0),
            )
        )

    skills = db.scalars(
        select(Skill).where(Skill.course_id == course_id).order_by(Skill.position)
    ).all()
    skill_ids = [s.id for s in skills]
    prereqs: dict[int, list[int]] = defaultdict(list)
    for skill_id, prereq_id in db.execute(
        select(SkillPrerequisite.skill_id, SkillPrerequisite.prerequisite_id)
        .where(SkillPrerequisite.skill_id.in_(skill_ids))
        .order_by(SkillPrerequisite.prerequisite_id)
    ).all():
        prereqs[skill_id].append(prereq_id)
    question_rows = db.execute(
        select(
            Question.skill_id,
            func.count(),
            func.count(case((Question.lesson_id.is_(None), 1))),
        )
        .where(Question.course_id == course_id, Question.status == "active")
        .group_by(Question.skill_id)
    ).all()
    question_counts = {sid: total for sid, total, _ in question_rows}
    practice_counts = {sid: practice for sid, _, practice in question_rows}

    counts = _counts(db).get(course.id, (0, 0, 0))
    return CourseDetailOut(
        **_course_out(course, counts),
        units=[
            UnitOut(id=u.id, code=u.code, title=u.title, position=u.position, lessons=by_unit[u.id])
            for u in units
        ],
        skills=[
            SkillOut(
                id=s.id,
                code=s.code,
                name=s.name,
                description=s.description,
                position=s.position,
                prerequisite_ids=prereqs[s.id],
                question_count=question_counts.get(s.id, 0),
                practice_question_count=practice_counts.get(s.id, 0),
            )
            for s in skills
        ],
    )


def get_lesson(db: Session, lesson_id: int) -> LessonOut | None:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or lesson.status != "active":
        return None
    unit = db.get(Unit, lesson.unit_id)
    if _published_course(db, unit.course_id) is None:
        return None
    video = None
    if lesson.video_id is not None:
        video = VideoOut(
            provider=lesson.video_provider,
            id=lesson.video_id,
            source=lesson.video_source,
            duration_sec=lesson.duration_sec,
        )
    exercise_count = (
        db.scalar(
            select(func.count())
            .select_from(Question)
            .where(Question.lesson_id == lesson.id, Question.status == "active")
        )
        or 0
    )
    return LessonOut(
        id=lesson.id,
        course_id=unit.course_id,
        unit_id=unit.id,
        code=lesson.code,
        title=lesson.title,
        position=lesson.position,
        body=lesson.body,
        est_minutes=lesson.est_minutes,
        video=video,
        skill_ids=_lesson_skill_ids(db, [lesson.id])[lesson.id],
        exercise_count=exercise_count,
    )
