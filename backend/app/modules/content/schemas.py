from pydantic import BaseModel, ConfigDict


class CourseOut(BaseModel):
    """Khóa học trong danh sách, kèm số chương, bài, câu hỏi đang dùng."""

    id: int
    code: str
    title: str
    description: str | None = None
    unit_count: int = 0
    lesson_count: int = 0
    question_count: int = 0


class SkillOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    description: str | None = None
    position: int
    prerequisite_ids: list[int] = []
    question_count: int = 0
    practice_question_count: int = 0


class LessonBriefOut(BaseModel):
    """Bài trong mục lục chương (không kèm nội dung)."""

    id: int
    code: str
    title: str
    position: int
    est_minutes: int
    has_video: bool
    skill_ids: list[int]
    exercise_count: int = 0


class UnitOut(BaseModel):
    id: int
    code: str
    title: str
    position: int
    lessons: list[LessonBriefOut]


class CourseDetailOut(CourseOut):
    """Khóa học đầy đủ: chương → bài, và sơ đồ kỹ năng."""

    units: list[UnitOut]
    skills: list[SkillOut]


class VideoOut(BaseModel):
    provider: str
    id: str
    source: str
    duration_sec: int


class LessonOut(BaseModel):
    id: int
    course_id: int
    unit_id: int
    code: str
    title: str
    position: int
    body: str
    est_minutes: int
    video: VideoOut | None = None
    skill_ids: list[int]
    exercise_count: int = 0
