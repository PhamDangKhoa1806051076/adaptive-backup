"""Nhóm 7: tư vấn học vụ.

Bảng điểm do sinh viên tự khai (hoặc nạp mẫu): mỗi dòng là một lần học một học phần. Học lại /
học cải thiện là một dòng khác cùng mã môn ở học kỳ sau. Tên và số tín chỉ chép lại trên từng
dòng để môn ngoài chương trình mẫu vẫn tính được.
"""

from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import created_at_column


class StudentGrade(Base):
    __tablename__ = "student_grades"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "subject_code", "term", name="uq_student_grades_user_subject_term"
        ),
        CheckConstraint("score10 >= 0 AND score10 <= 10", name="ck_student_grades_score10"),
        CheckConstraint("credits BETWEEN 1 AND 15", name="ck_student_grades_credits"),
        CheckConstraint("term BETWEEN 1 AND 20", name="ck_student_grades_term"),
        Index("ix_student_grades_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    subject_code: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(200))
    credits: Mapped[int] = mapped_column(SmallInteger)
    # Học kỳ thứ mấy của khóa (1, 2, 3…); học kỳ hè ghi chung số với học kỳ kế tiếp
    term: Mapped[int] = mapped_column(SmallInteger)
    score10: Mapped[float] = mapped_column(Float)
    created_at: Mapped[datetime] = created_at_column()
