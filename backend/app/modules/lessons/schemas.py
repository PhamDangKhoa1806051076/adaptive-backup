from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.learning import CompletedVia, VideoProvider

LessonStatus = Literal["not_started", "in_progress", "completed"]
ProgressEventName = Literal["play", "pause", "seek", "heartbeat", "ended"]


class LessonProgressOut(BaseModel):
    """Learner progress state for a single lesson."""

    status: LessonStatus
    watched_sec: int
    last_position_sec: int
    completed_at: datetime | None = None
    completed_via: CompletedVia | None = None


class LessonProgressIn(BaseModel):
    """Player progress update payload for a video lesson."""

    position_sec: int = Field(ge=0, le=86400)
    event: ProgressEventName


class LessonProgressRecordOut(LessonProgressOut):
    """Progress response after recording a player event, noting new completion."""

    just_completed: bool


class SkillRefOut(BaseModel):
    """Compact skill reference displayed alongside lessons and prerequisites."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str


class LessonVideoOut(BaseModel):
    """Embedded video metadata for a lesson."""

    provider: VideoProvider
    id: str
    source: str
    duration_sec: int


class LessonSummaryOut(BaseModel):
    """Lesson summary item grouped under a skill with learner progress."""

    id: int
    code: str
    title: str
    position: int
    has_video: bool
    duration_sec: int | None
    progress: LessonProgressOut


class SkillLessonsOut(BaseModel):
    """Active lessons for a skill along with its prerequisite skill ids."""

    skill: SkillRefOut
    prerequisite_skill_ids: list[int]
    lessons: list[LessonSummaryOut]


class LessonDetailOut(BaseModel):
    """Full lesson content, embedded video metadata, prerequisites, and progress."""

    id: int
    code: str
    title: str
    position: int
    body: str
    skill: SkillRefOut
    prerequisites: list[SkillRefOut]
    video: LessonVideoOut | None
    progress: LessonProgressOut
