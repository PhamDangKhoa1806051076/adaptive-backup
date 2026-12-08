from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.modules.advising.schemas import FinanceOut, SummaryOut

Topic = Literal["hoc_vu", "tai_chinh", "tuyen_sinh", "tam_ly", "khac"]
Status = Literal["new", "in_progress", "done"]


class ChatLine(BaseModel):
    role: Literal["user", "learner", "assistant"]
    content: str = Field(max_length=4000)


class SupportIn(BaseModel):
    """Sinh viên đã đăng nhập nhờ cán bộ từ khung chat tư vấn."""

    source: Literal["advising", "lesson", "track"] = "advising"
    question: str = Field(min_length=1, max_length=2000)
    note: str | None = Field(default=None, max_length=2000)
    contact: str | None = Field(default=None, max_length=200)
    transcript: list[ChatLine] = Field(default_factory=list, max_length=10)


class PublicSupportIn(BaseModel):
    """Học sinh hỏi tuyển sinh (không đăng nhập): bắt buộc để lại cách liên lạc."""

    name: str = Field(min_length=1, max_length=120)
    contact: str = Field(min_length=5, max_length=200)
    question: str = Field(min_length=1, max_length=2000)
    note: str | None = Field(default=None, max_length=2000)
    transcript: list[ChatLine] = Field(default_factory=list, max_length=10)


class SupportPatch(BaseModel):
    status: Status | None = None
    staff_note: str | None = Field(default=None, max_length=4000)


class SupportOut(BaseModel):
    id: int
    source: str
    topic: Topic
    topic_label: str
    crisis: bool
    question: str
    note: str | None
    status: Status
    staff_note: str | None
    created_at: datetime
    updated_at: datetime


class StaffSupportOut(SupportOut):
    user_id: int | None
    requester: str  # tên + email sinh viên, hoặc tên + liên lạc của học sinh
    contact: str | None
    transcript: list[ChatLine] | None
    handled_by_name: str | None


class StudentProfileOut(BaseModel):
    """Hồ sơ học vụ của sinh viên gửi yêu cầu (số do code tính, giống trang Tư vấn học vụ)."""

    student: str
    has_grades: bool
    summary: SummaryOut | None
    finance: FinanceOut | None
