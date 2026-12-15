"""Bảng điểm của sinh viên và các số liệu tư vấn học vụ (đọc / ghi database, gọi bộ tính calc)."""

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.advising import StudentGrade
from app.models.content import Course
from app.models.user import User
from app.modules.advising import calc
from app.modules.advising import finance as finance_mod
from app.modules.advising.rules import load_curriculum, load_rules
from app.modules.advising.schemas import GradeIn, GradePatch


def list_grades(db: Session, user: User) -> list[StudentGrade]:
    return list(
        db.scalars(
            select(StudentGrade)
            .where(StudentGrade.user_id == user.id)
            .order_by(StudentGrade.term, StudentGrade.subject_code)
        )
    )


def rows_of(grades: list[StudentGrade]) -> list[calc.GradeRow]:
    return [calc.GradeRow(g.subject_code, g.title, g.credits, g.term, g.score10) for g in grades]


def grade_out(g: StudentGrade) -> dict:
    rules = load_rules()
    letter = rules.grade(g.score10)
    return {
        "id": g.id,
        "subject_code": g.subject_code,
        "title": g.title,
        "credits": g.credits,
        "term": g.term,
        "score10": g.score10,
        "letter": letter.letter,
        "point4": letter.point4,
        "passed": rules.passed(g.score10),
        "in_curriculum": g.subject_code in load_curriculum().subjects,
    }


def add_grade(db: Session, user: User, data: GradeIn) -> StudentGrade:
    code = data.subject_code.strip().upper()
    subj = load_curriculum().subjects.get(code)
    title = (data.title or "").strip() or (subj.title if subj else "")
    credits = data.credits or (subj.credits if subj else None)
    if not title or not credits:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"Môn {code} không có trong chương trình mẫu: cần nhập tên môn và số tín chỉ",
        )
    g = StudentGrade(
        user_id=user.id,
        subject_code=code,
        title=title,
        credits=credits,
        term=data.term,
        score10=round(data.score10, 1),
    )
    db.add(g)
    _commit(db)
    return g


def _own(db: Session, user: User, grade_id: int) -> StudentGrade:
    g = db.get(StudentGrade, grade_id)
    if g is None or g.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy dòng điểm")
    return g


def update_grade(db: Session, user: User, grade_id: int, data: GradePatch) -> StudentGrade:
    g = _own(db, user, grade_id)
    if data.title is not None and data.title.strip():
        g.title = data.title.strip()
    if data.credits is not None:
        g.credits = data.credits
    if data.term is not None:
        g.term = data.term
    if data.score10 is not None:
        g.score10 = round(data.score10, 1)
    _commit(db)
    return g


def delete_grade(db: Session, user: User, grade_id: int) -> None:
    db.delete(_own(db, user, grade_id))
    db.commit()


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Môn này đã có điểm ở học kỳ đó, hãy sửa dòng cũ"
        ) from e


def course_ids(db: Session) -> dict[str, int]:
    """course.code → id của các khóa đã xuất bản (để dẫn sang khóa ôn tương ứng)."""
    return {
        code: cid
        for cid, code in db.execute(
            select(Course.id, Course.code).where(Course.status == "published")
        ).all()
    }


def _link(items: list[dict], ids: dict[str, int]) -> list[dict]:
    for it in items:
        it["course_id"] = ids.get(it.pop("course", None) or "")
    return items


def summary(db: Session, user: User) -> dict:
    out = calc.summarize(rows_of(list_grades(db, user)), load_rules(), load_curriculum())
    ids = course_ids(db)
    _link(out["debts"], ids)
    _link(out["improvements"], ids)
    return out


def curriculum(db: Session) -> dict:
    rules, cur = load_rules(), load_curriculum()
    ids = course_ids(db)
    return {
        "program": cur.program,
        "total_credits": cur.total_credits,
        "rules_source": rules.source,
        "pass_min10": rules.pass_min10,
        "retake_policy": rules.retake_policy,
        "grade_scale": [
            {"letter": g.letter, "min10": g.min10, "point4": g.point4} for g in rules.grade_scale
        ],
        "subjects": [
            {
                "code": s.code,
                "title": s.title,
                "credits": s.credits,
                "semester": s.semester,
                "required": s.required,
                "prerequisites": list(s.prerequisites),
                "course_id": ids.get(s.course or ""),
            }
            for s in sorted(cur.subjects.values(), key=lambda s: (s.semester, s.code))
        ],
    }


def simulate(db: Session, user: User, target_gpa: float | None, retakes) -> dict:
    return calc.simulate(
        rows_of(list_grades(db, user)),
        load_rules(),
        load_curriculum(),
        target_gpa=target_gpa,
        retakes=[(r.code, r.score10) for r in retakes],
    )


def finance(db: Session, user: User) -> dict:
    cur = load_curriculum()
    s = calc.summarize(rows_of(list_grades(db, user)), load_rules(), cur)
    return finance_mod.finance_summary(s, finance_mod.load_finance(), cur)
