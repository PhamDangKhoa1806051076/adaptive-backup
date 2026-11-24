"""Ghi danh: kiểm tra người dùng có quyền học hoặc dạy một khóa."""

from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.content import Course
from app.models.user import Enrollment, User


def published_course(db: Session, course_id: int) -> Course:
    course = db.get(Course, course_id)
    if course is None or course.status != "published":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy khóa học")
    return course


def get_enrollment(db: Session, user_id: int, course_id: int) -> Enrollment | None:
    return db.scalar(
        select(Enrollment).where(Enrollment.user_id == user_id, Enrollment.course_id == course_id)
    )


def ensure_learning(db: Session, user: User, course_id: int) -> Enrollment:
    """Người học bắt đầu học một khóa đã xuất bản thì được ghi danh tự động làm learner.

    Ghi danh đã dừng (dropped) thì không tự mở lại. Quyền teacher của khóa chỉ cấp
    tường minh (seed / phân công), không tự phong qua hàm này. Flush trong savepoint;
    người gọi tự commit.
    """
    published_course(db, course_id)
    enrollment = get_enrollment(db, user.id, course_id)
    if enrollment is None:
        try:
            with db.begin_nested():
                enrollment = Enrollment(
                    user_id=user.id,
                    course_id=course_id,
                    role="learner",
                    status="active",
                    enrolled_at=datetime.now(UTC),
                )
                db.add(enrollment)
                db.flush()
        except IntegrityError:
            enrollment = get_enrollment(db, user.id, course_id)
            if enrollment is None:
                raise
    if enrollment.status == "dropped":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Bạn đã rời khóa học này")
    return enrollment


def require_teacher(db: Session, user: User, course_id: int) -> None:
    """Chỉ giảng viên của khóa (hoặc admin) mới xem dữ liệu học viên."""
    if user.role == "admin":
        return
    enrollment = get_enrollment(db, user.id, course_id)
    if enrollment is None or enrollment.role != "teacher" or enrollment.status != "active":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Bạn không phải giảng viên của khóa này")
