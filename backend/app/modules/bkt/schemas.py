from pydantic import BaseModel

from app.modules.bkt.engine import MasteryStatus


class SkillMasteryOut(BaseModel):
    """Public BKT mastery state for a single skill (excludes internal BKT parameters)."""

    skill_id: int
    skill_name: str
    p_mastery: float
    predicted_correct: float
    attempts_count: int
    status: MasteryStatus
