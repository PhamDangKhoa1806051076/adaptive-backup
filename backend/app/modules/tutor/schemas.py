from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.core.config import settings


class ChatIn(BaseModel):
    """Một câu hỏi. Theo bài: lesson_id; theo mục tiêu: scope="track" (track_code bỏ trống là
    mục tiêu đang theo); cố vấn học vụ: scope="advising"."""

    scope: Literal["lesson", "track", "advising"]
    lesson_id: int | None = None
    track_code: str | None = Field(default=None, max_length=50)
    message: str = Field(min_length=1, max_length=settings.TUTOR_MAX_QUESTION)

    @model_validator(mode="after")
    def _scope(self):
        if self.scope == "lesson" and self.lesson_id is None:
            raise ValueError("Hỏi theo bài cần lesson_id")
        return self


class Citation(BaseModel):
    n: int
    chunk_id: int
    label: str
    source_type: str
    lesson_id: int | None
    course_id: int | None
    cited: bool


class TutorMessageOut(BaseModel):
    id: int
    role: Literal["learner", "assistant"]
    content: str
    citations: list[Citation] = []
    created_at: datetime


class TutorHistoryOut(BaseModel):
    scope: Literal["lesson", "track", "advising"]
    title: str
    track_code: str | None
    ai_mode: Literal["fake", "ollama"]
    messages: list[TutorMessageOut]


class ClearOut(BaseModel):
    deleted: int
