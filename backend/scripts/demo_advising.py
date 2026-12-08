"""Tạo 3 tài khoản demo có bảng điểm để thử trang Tư vấn học vụ (/tu-van).

Chạy từ thư mục backend/ (sau khi đã chạy migration):

    python -m scripts.demo_advising            # tạo (hoặc tạo lại) 3 tài khoản
    python -m scripts.demo_advising --report   # in GPA, nợ môn, cảnh báo của 3 tài khoản

Mật khẩu demo12345. Bảng điểm theo chương trình mẫu data/advising/curriculum.json:

- demo-nomon@example.com     Lê Hoàng Nam, học kỳ 3: nợ COS120 (đang chặn chuỗi Cơ sở dữ liệu,
  Công nghệ phần mềm, Đồ án) và CMP172, MAT101 học lại mới qua; GPA thấp, sát/chạm ngưỡng cảnh báo.
- demo-caithien@example.com  Phạm Thu Hà, học kỳ 4: không nợ, GPA 2.81 (Khá), muốn ra trường loại
  Giỏi; 5 môn điểm C/D+ đáng cải thiện: CMP172, MAT101, MAT102, POL101 (D+) và CMP174 (C).
- demo-thieutien@example.com Võ Thanh Tâm, học kỳ 2: nợ COS120, GPA 2.29 (Trung bình), học kỳ 2
  chưa đạt học bổng khuyến khích; để thử mục "Học phí & hỗ trợ tài chính" (thiếu tiền kỳ tới).

Thêm demo-canbo@example.com (Cán bộ Tư vấn, vai trò giảng viên) để xử lý yêu cầu "Nhờ cán bộ hỗ
trợ" ở trang /ho-tro.

Chỉ đụng tới các tài khoản này: chạy lại thì xoá đúng các tài khoản đó (kèm dữ liệu) rồi tạo lại.
"""

import argparse
from dataclasses import dataclass

from sqlalchemy import delete, select

from app.core.db import SessionLocal
from app.core.security import hash_password
from app.models.advising import StudentGrade
from app.models.user import User
from app.modules.advising import calc
from app.modules.advising.rules import load_curriculum, load_rules
from app.modules.advising.service import rows_of

PASSWORD = "demo12345"
STAFF = ("demo-canbo@example.com", "Cán bộ Tư vấn")


@dataclass(frozen=True)
class Account:
    email: str
    name: str
    grades: tuple[tuple[int, str, float], ...]  # (học kỳ, mã môn, điểm thang 10)


ACCOUNTS = (
    Account(
        "demo-nomon@example.com",
        "Lê Hoàng Nam",
        (
            (1, "MAT101", 3.2),
            (1, "POL101", 6.0),
            (1, "CMP1074", 5.3),
            (2, "ENC", 6.8),
            (2, "COS120", 3.0),
            (2, "OOP201", 5.0),
            (2, "MAT101", 4.6),
            (3, "CMP172", 3.6),
            (3, "CMP175", 5.8),
            (3, "MAT102", 4.2),
        ),
    ),
    Account(
        "demo-caithien@example.com",
        "Phạm Thu Hà",
        (
            (1, "MAT101", 5.2),
            (1, "POL101", 5.0),
            (1, "CMP1074", 8.6),
            (2, "ENC", 8.1),
            (2, "MAT102", 5.2),
            (2, "COS120", 7.8),
            (2, "OOP201", 8.4),
            (3, "CMP172", 5.4),
            (3, "COS135", 8.8),
            (3, "CMP175", 9.0),
            (4, "COS136", 8.2),
            (4, "CMP174", 5.9),
            (4, "SWE301", 7.6),
        ),
    ),
    Account(
        "demo-thieutien@example.com",
        "Võ Thanh Tâm",
        (
            (1, "MAT101", 7.0),
            (1, "POL101", 6.5),
            (1, "CMP1074", 7.2),
            (2, "ENC", 6.8),
            (2, "MAT102", 6.0),
            (2, "COS120", 3.8),
            (2, "OOP201", 7.5),
        ),
    ),
)


def create(db) -> list[User]:
    emails = [a.email for a in ACCOUNTS] + [STAFF[0]]
    db.execute(delete(User).where(User.email.in_(emails)))
    db.commit()
    staff = User(email=STAFF[0], password_hash=hash_password(PASSWORD), full_name=STAFF[1])
    staff.role = "teacher"
    db.add(staff)
    cur = load_curriculum()
    users = []
    for acc in ACCOUNTS:
        user = User(
            email=acc.email,
            password_hash=hash_password(PASSWORD),
            full_name=acc.name,
            role="learner",
        )
        db.add(user)
        db.flush()
        for term, code, score in acc.grades:
            subj = cur.subjects[code]
            db.add(
                StudentGrade(
                    user_id=user.id,
                    subject_code=code,
                    title=subj.title,
                    credits=subj.credits,
                    term=term,
                    score10=score,
                )
            )
        users.append(user)
    db.commit()
    return users


def report(db) -> None:
    rules, cur = load_rules(), load_curriculum()
    for acc in ACCOUNTS:
        user = db.scalar(select(User).where(User.email == acc.email))
        if user is None:
            print(f"  {acc.email}: chưa có")
            continue
        grades = db.scalars(select(StudentGrade).where(StudentGrade.user_id == user.id)).all()
        s = calc.summarize(rows_of(list(grades)), rules, cur)
        debts = ", ".join(f"{d['code']} (chặn {len(d['blocks'])})" for d in s["debts"]) or "không"
        warns = ", ".join(f"{w['code']}:{w['level']}" for w in s["warnings"]) or "không"
        print(
            f"  {acc.email:27} HK{s['current_term']} GPA {s['gpa']} ({s['classification']}), "
            f"tích lũy {s['earned_credits']} tc, nợ: {debts}; cảnh báo: {warns}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--report", action="store_true", help="chỉ in số liệu, không tạo lại")
    args = parser.parse_args()
    with SessionLocal() as db:
        if not args.report:
            create(db)
            print(f"Đã tạo {len(ACCOUNTS)} tài khoản tư vấn học vụ (mật khẩu {PASSWORD}):")
            print(f"  {STAFF[0]:27} cán bộ xử lý yêu cầu hỗ trợ (/ho-tro)")
        report(db)


if __name__ == "__main__":
    main()
