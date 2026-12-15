"""Nhóm 1: người dùng và ghi danh."""

from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import check_in, created_at_column

USER_ROLES = ("learner", "teacher", "admin")
ENROLLMENT_ROLES = ("learner", "teacher")
ENROLLMENT_STATUSES = ("active", "completed", "dropped")


class User(Base):
    __tablename__ = "users"
    __table_args__ = (check_in("role", USER_ROLES, "ck_users_role"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    full_name: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(Text, default="learner", server_default=text("'learner'"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = created_at_column()


class Enrollment(Base):
    """Ai thuộc khóa nào. Giảng viên của khóa cũng là một dòng ghi danh (role = teacher)."""

    __tablename__ = "enrollments"
    __table_args__ = (
        UniqueConstraint("user_id", "course_id", name="uq_enrollments_user_id_course_id"),
        check_in("role", ENROLLMENT_ROLES, "ck_enrollments_role"),
        check_in("status", ENROLLMENT_STATUSES, "ck_enrollments_status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="RESTRICT"), index=True
    )
    role: Mapped[str] = mapped_column(Text, default="learner", server_default=text("'learner'"))
    status: Mapped[str] = mapped_column(Text, default="active", server_default=text("'active'"))
    enrolled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    created_at: Mapped[datetime] = created_at_column()
