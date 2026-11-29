from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

TrackKind = Literal["major", "career"]
Importance = Literal["core", "important", "elective", "optional"]
Ring = Literal["near", "mid", "far", "completed"]
Readiness = Literal["ready", "in_progress", "locked", "completed"]


class TrackBrief(BaseModel):
    id: int
    code: str
    title: str
    kind: TrackKind
    description: str


class TrackListItem(TrackBrief):
    core_count: int
    total_courses: int


class TrackListOut(BaseModel):
    active_track_code: str | None
    tracks: list[TrackListItem]


class ActiveTrackIn(BaseModel):
    track_code: str = Field(min_length=1, max_length=50)


class CourseRef(BaseModel):
    course_id: int
    course_code: str
    subject_code: str
    title: str


class MatrixNode(CourseRef):
    importance: Importance
    weight: float
    vector_similarity: float
    effective_importance: float
    distance: float
    ring: Ring
    readiness: Readiness
    prereq_depth: int
    mastery_ratio: float
    completed_lessons: int
    total_lessons: int
    is_background_known: bool
    missing_prerequisites: list[CourseRef]
    unlocks: list[CourseRef]
    reason: str
    angle_deg: int


class MatrixEdge(BaseModel):
    from_course_id: int
    from_subject_code: str
    to_course_id: int
    to_subject_code: str
    satisfied: bool


class MatrixSummary(BaseModel):
    total_courses: int
    completed_count: int
    near_count: int
    mid_count: int
    far_count: int
    core_completed: int
    core_total: int


class TrackMatrixOut(BaseModel):
    has_selected_track: bool
    is_preview: bool
    active_track_code: str | None
    track: TrackBrief
    summary: MatrixSummary
    nodes: list[MatrixNode]
    edges: list[MatrixEdge]


class BackgroundIn(BaseModel):
    known: bool


class BackgroundOut(BaseModel):
    course_id: int
    known: bool


class AdviceFocus(BaseModel):
    course_id: int
    subject_code: str
    title: str
    why: str


class TrackAdviceOut(BaseModel):
    track_code: str
    source: Literal["ai", "fallback"]
    model: str | None = None
    generated_at: datetime
    headline: str
    focus_now: list[AdviceFocus]
    warnings: list[str]
    can_defer: str
    ai_error: bool = False  # lần phân tích AI gần nhất cho đúng dữ liệu này bị lỗi
    ai_pending: bool = False  # AI đang phân tích nền
