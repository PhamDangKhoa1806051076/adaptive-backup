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
