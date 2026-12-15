from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

# Bước này hỗ trợ bài tập trong bài và luyện theo kỹ năng; kiểm tra chương, thi thử làm sau.
StartMode = Literal["lesson_exercise", "practice"]
SessionEventType = Literal["focus_lost", "focus_back", "idle_start", "idle_end", "hint_open"]


class StartSessionIn(BaseModel):
    course_id: int
    mode: StartMode
    lesson_id: int | None = None
    skill_id: int | None = None
    difficulty: int | None = Field(default=None, ge=1, le=3)
    size: int = Field(default=5, ge=1, le=20)
    # Phiên mở từ một việc luyện tập trong lộ trình (origin = ai_plan)
    plan_item_id: int | None = None


class OptionOut(BaseModel):
    id: int
    label: str
    content: str


class OptionReviewOut(OptionOut):
    is_correct: bool
    rationale: str


class AnswerResultOut(BaseModel):
    question_id: int
    selected_option_id: int | None
    is_correct: bool
    is_rapid_guess: bool
    correct_option_id: int
    explanation: str
    options: list[OptionReviewOut]


class QuestionOut(BaseModel):
    id: int
    position: int
    skill_id: int
    difficulty: int
    content: str
    passage: str | None = None
    options: list[OptionOut]
    # Đã trả lời thì kèm kết quả (để làm tiếp hoặc xem lại phiên)
    result: AnswerResultOut | None = None


class SessionOut(BaseModel):
    id: int
    course_id: int
    mode: str
    origin: str
    lesson_id: int | None
    unit_id: int | None
    started_at: datetime
    finished_at: datetime | None
    end_reason: str | None
    total: int
    answered: int
    correct: int
    active_sec: int
    questions: list[QuestionOut]


class AnswerIn(BaseModel):
    question_id: int
    # null = bỏ qua câu
    selected_option_id: int | None = None
    time_spent_ms: int = Field(ge=0, le=3_600_000)
    answer_changes: int = Field(default=0, ge=0, le=100)
    used_hint: bool = False


class SessionEventIn(BaseModel):
    type: SessionEventType
    question_id: int | None = None
    at: datetime | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class SessionEventsIn(BaseModel):
    events: list[SessionEventIn] = Field(min_length=1, max_length=50)


class FinishIn(BaseModel):
    reason: Literal["submitted", "abandoned"] = "submitted"


class SessionSummaryOut(BaseModel):
    id: int
    end_reason: str
    total: int
    answered: int
    correct: int
    rapid_guesses: int
    percent: int
    active_sec: int
