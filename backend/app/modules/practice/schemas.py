from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models.activity import PracticeMode
from app.models.content import QuestionType

MAX_SESSION_SIZE = 100
MAX_SKILL_FILTER = 50
# Một câu trắc nghiệm không cần quá 1 giờ; chặn giá trị rác làm lệch thống kê thời gian
MAX_TIME_SPENT_MS = 60 * 60 * 1000


class PracticeSessionCreateIn(BaseModel):
    """Input payload to start a practice session."""

    subject_id: int
    skill_ids: list[int] | None = Field(default=None, max_length=MAX_SKILL_FILTER)
    size: int = Field(default=10, ge=1, le=MAX_SESSION_SIZE)
    # practice: người học chọn kỹ năng; adaptive: hệ thống tự chọn câu theo lộ trình;
    # mock: thi thử, trộn câu từ mọi kỹ năng và giới hạn thời gian
    mode: PracticeMode = PracticeMode.PRACTICE
    # Chỉ dùng với kiểm tra chương (unit_test)
    unit_id: int | None = None

    @model_validator(mode="after")
    def _adaptive_has_no_skill_filter(self) -> "PracticeSessionCreateIn":
        if self.mode == PracticeMode.UNIT_TEST:
            if self.unit_id is None:
                raise ValueError("Kiểm tra chương cần unit_id")
            if self.skill_ids:
                raise ValueError("Kiểm tra chương lấy câu theo chương, không nhận skill_ids")
        elif self.unit_id is not None:
            raise ValueError("unit_id chỉ dùng cho kiểm tra chương")
        if self.mode == PracticeMode.ADAPTIVE and self.skill_ids:
            raise ValueError("Phiên luyện thông minh tự chọn kỹ năng, không nhận skill_ids")
        if self.mode == PracticeMode.PLACEMENT and self.skill_ids:
            raise ValueError("Kiểm tra đầu vào lấy câu từ mọi kỹ năng, không nhận skill_ids")
        if self.mode == PracticeMode.MOCK and self.skill_ids:
            raise ValueError("Bài thi thử lấy câu từ mọi kỹ năng, không nhận skill_ids")
        return self


class PracticeSessionOut(BaseModel):
    """Public practice session state."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    subject_id: int
    mode: PracticeMode
    unit_id: int | None = None
    started_at: datetime
    finished_at: datetime | None = None
    # total = số câu đã phát trong phiên, correct = số câu trả lời đúng
    total: int
    correct: int
    # Chỉ có ở bài thi thử: hạn nộp = started_at + total * 45 giây
    deadline_at: datetime | None = None
    # Chỉ có ở bài thi thử: số câu đúng dự đoán lúc tạo đề và độ lệch chuẩn
    predicted_correct: float | None = None
    predicted_sd: float | None = None


class PracticeOptionOut(BaseModel):
    """Question option returned during practice (correctness and rationale withheld)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    label: str
    content: str


class PassageOut(BaseModel):
    """Shared passage attached to a group of questions (e.g. TOEIC Part 6)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    content: str


class PracticeQuestionOut(BaseModel):
    """Question item returned when starting a session (explanation withheld)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    skill_id: int
    skill_code: str | None = None
    skill_name: str | None = None
    type: QuestionType
    content: str
    passage: PassageOut | None = None
    difficulty: int
    options: list[PracticeOptionOut]


class PracticeSessionStartOut(BaseModel):
    """Response payload returned when starting a practice session."""

    session: PracticeSessionOut
    questions: list[PracticeQuestionOut]


class SubmitAnswerIn(BaseModel):
    """Input payload for submitting an answer to a question in a session."""

    question_id: int
    # null = bỏ qua câu (được tính là sai)
    option_id: int | None
    time_spent_ms: int = Field(ge=0, le=MAX_TIME_SPENT_MS)


class OptionFeedbackOut(BaseModel):
    """Question option with correctness and rationale revealed after answering."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    label: str
    content: str
    is_correct: bool
    rationale: str | None = None


class QuestionFeedbackOut(BaseModel):
    """Correctness metadata and explanation revealed once a question is resolved."""

    question_id: int
    correct_option_id: int
    correct_option_label: str
    explanation: str
    options: list[OptionFeedbackOut]


class SubmitAnswerOut(QuestionFeedbackOut):
    """Immediate grading feedback returned after submitting an answer."""

    attempt_id: int
    session_id: int
    selected_option_id: int | None
    is_correct: bool
    selected_option_rationale: str | None = None
    mastery_before: float | None = None
    mastery_after: float | None = None
    # Trả lời quá nhanh: lượt được lưu nhưng không tính vào năng lực
    is_rapid_guess: bool = False


class ResultCounts(BaseModel):
    """Bộ đếm kết quả.

    total = số câu đã phát; answered = số câu có chọn đáp án; skipped = số câu gửi bỏ qua;
    unanswered = số câu chưa gửi gì. score = correct / total * 100 (câu bỏ qua hoặc chưa làm
    tính là sai); accuracy = correct / answered (độ chính xác trên các câu đã chọn đáp án).
    """

    total: int
    answered: int
    skipped: int
    unanswered: int
    correct: int
    score: float
    accuracy: float


class SkillResultOut(ResultCounts):
    """Aggregated practice result for a single skill in a finished session."""

    skill_id: int
    skill_code: str
    skill_name: str
    avg_time_spent_ms: float


class PracticeSessionFinishOut(ResultCounts):
    """Final score and per-skill breakdown returned when finishing a session."""

    session_id: int
    subject_id: int
    started_at: datetime
    finished_at: datetime
    by_skill: list[SkillResultOut]


class PracticeSessionDetailOut(BaseModel):
    """Full state of a practice session, including questions, answers, and optional result."""

    session: PracticeSessionOut
    questions: list[PracticeQuestionOut]
    answers: list[SubmitAnswerOut]
    result: PracticeSessionFinishOut | None = None
    unanswered_feedbacks: list[QuestionFeedbackOut] = Field(default_factory=list)


class PracticeSessionSummaryOut(PracticeSessionOut):
    """Summary entry for listing a learner's practice sessions."""

    # số câu đã nộp, kể cả bỏ qua
    submitted: int
