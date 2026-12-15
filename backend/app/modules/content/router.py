from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.modules.content import service
from app.modules.content.schemas import CourseDetailOut, CourseOut, LessonOut

router = APIRouter(tags=["content"], dependencies=[Depends(get_current_user)])
DB = Annotated[Session, Depends(get_db)]


@router.get("/courses", response_model=list[CourseOut])
def list_courses(db: DB):
    """Danh sách khóa đã xuất bản."""
    return service.list_courses(db)


@router.get("/courses/{course_id}", response_model=CourseDetailOut)
def get_course(course_id: int, db: DB):
    """Khóa học: chương → bài và sơ đồ kỹ năng."""
    course = service.get_course(db, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy khóa học")
    return course


@router.get("/lessons/{lesson_id}", response_model=LessonOut)
def get_lesson(lesson_id: int, db: DB):
    """Nội dung một bài học."""
    lesson = service.get_lesson(db, lesson_id)
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy bài học")
    return lesson
