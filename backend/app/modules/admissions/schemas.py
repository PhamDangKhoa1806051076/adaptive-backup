from typing import Literal

from pydantic import BaseModel, Field

from app.core.config import settings

SAMPLE_NOTE = (
    "Số liệu mẫu: ngành, chỉ tiêu, điểm chuẩn và học phí là số giả định để thử tư vấn, không phải "
    "số thật của trường. Hãy đối chiếu đề án tuyển sinh chính thức và hỏi phòng Tuyển sinh."
)


class YearScore(BaseModel):
    year: int
    score: float


class MethodOut(BaseModel):
    code: str
    label: str
    scale: float


class ProgramOut(BaseModel):
    code: str
    track: str
    title: str
    summary: str
    careers: list[str]
    combos: list[str]
    quota: int
    cutoffs: dict[str, list[YearScore]]  # phương thức -> điểm chuẩn mẫu theo năm


class ComboOut(BaseModel):
    code: str
    subjects: list[str]


class OptionOut(BaseModel):
    code: str
    label: str
    points: float


class QuestionOut(BaseModel):
    dimension: str
    label: str
    text: str


class ProgramsOut(BaseModel):
    note: str = SAMPLE_NOTE
    source: str
    rules_source: str
    years: list[int]
    methods: list[MethodOut]
    combos: list[ComboOut]
    areas: list[OptionOut]
    groups: list[OptionOut]
    questions: list[QuestionOut]
    programs: list[ProgramOut]
    ai_mode: str


class CheckIn(BaseModel):
    combo: str = Field(max_length=5)
    scores: list[float] = Field(min_length=3, max_length=3)
    area: str = Field(default="KV3", max_length=10)
    group: str = Field(default="", max_length=10)


class Trend(BaseModel):
    years: list[int]
    values: list[float]
    change: float
    direction: str


class ChanceRow(BaseModel):
    code: str
    title: str
    cutoff: float
    diff: float
    chance: Literal["high", "consider", "low"]
    chance_label: str
    trend: Trend


class NotAccepting(BaseModel):
    code: str
    title: str
    combos: list[str]


class CheckOut(BaseModel):
    note: str = SAMPLE_NOTE
    combo: str | None
    subjects: list[str]
    scores: list[float] | None
    raw_total: float
    priority: float
    total: float
    year: int
    method: str
    programs: list[ChanceRow]
    not_accepting: list[NotAccepting]


class InterestIn(BaseModel):
    answers: list[int] = Field(min_length=1, max_length=20)


class InterestRow(BaseModel):
    code: str
    track: str
    title: str
    match: int
    reasons: list[str]


class InterestOut(BaseModel):
    note: str = (
        "Gợi ý dựa trên sở thích em tự chọn, chỉ để tham khảo. Sau khi vào học, trang Định hướng "
        "sẽ gợi ý lộ trình theo kết quả học thật."
    )
    programs: list[InterestRow]


class HistoryItem(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class AdmissionChatIn(BaseModel):
    """Một câu hỏi tư vấn tuyển sinh. Không đăng nhập nên lịch sử do trình duyệt gửi kèm
    (tối đa 6 tin gần nhất); check là lần đối chiếu điểm gần nhất trên trang (nếu có)."""

    message: str = Field(min_length=1, max_length=settings.ADMISSION_MAX_QUESTION)
    history: list[HistoryItem] = Field(default=[], max_length=6)
    check: CheckIn | None = None
