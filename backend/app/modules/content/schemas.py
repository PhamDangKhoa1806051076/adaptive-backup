from pydantic import BaseModel, ConfigDict


class SubjectOut(BaseModel):
    """Public subject summary returned by content endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    description: str | None = None
    skill_count: int = 0
    question_count: int = 0


class SkillOut(BaseModel):
    """Public skill summary for a subject (excludes internal BKT parameters)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    subject_id: int
    code: str
    name: str
    description: str | None = None
    question_count: int = 0
    unit_id: int | None = None
    position: int = 0


class UnitTestStatsOut(BaseModel):
    """Kết quả kiểm tra chương của người học: lần gần nhất và lần cao nhất."""

    attempts: int
    best_correct: int
    best_total: int
    best_score: float
    last_correct: int
    last_total: int
    last_finished_at: str
    passed: bool


class UnitOut(BaseModel):
    """Chương của môn: kỹ năng theo thứ tự và kết quả kiểm tra chương của người học."""

    id: int
    code: str
    title: str
    short_title: str
    position: int
    skill_ids: list[int]
    test: UnitTestStatsOut | None = None
