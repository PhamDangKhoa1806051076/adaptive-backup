from pydantic import BaseModel, Field


class GradeIn(BaseModel):
    """Một lần học một môn. Môn có trong chương trình mẫu thì bỏ trống tên và tín chỉ."""

    subject_code: str = Field(min_length=2, max_length=30)
    title: str | None = Field(default=None, max_length=200)
    credits: int | None = Field(default=None, ge=1, le=15)
    term: int = Field(ge=1, le=20)
    score10: float = Field(ge=0, le=10)


class GradePatch(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    credits: int | None = Field(default=None, ge=1, le=15)
    term: int | None = Field(default=None, ge=1, le=20)
    score10: float | None = Field(default=None, ge=0, le=10)


class GradeOut(BaseModel):
    id: int
    subject_code: str
    title: str
    credits: int
    term: int
    score10: float
    letter: str
    point4: float
    passed: bool
    in_curriculum: bool


class SubjectOut(BaseModel):
    code: str
    title: str
    credits: int
    semester: int
    required: bool
    prerequisites: list[str]
    course_id: int | None


class GradeScaleOut(BaseModel):
    letter: str
    min10: float
    point4: float


class CurriculumOut(BaseModel):
    program: str
    total_credits: int
    rules_source: str
    pass_min10: float
    retake_policy: str
    grade_scale: list[GradeScaleOut]
    subjects: list[SubjectOut]


class TermOut(BaseModel):
    term: int
    gpa: float | None
    credits: int
    failed_credits: int
    failed_ratio: float


class DebtOut(BaseModel):
    code: str
    title: str
    credits: int
    score10: float
    attempts: int
    required: bool
    blocks: list[str]
    blocks_direct: list[str]
    course_id: int | None


class ImprovementOut(BaseModel):
    code: str
    title: str
    credits: int
    score10: float
    letter: str
    point4: float
    target_point4: float
    target_min10: float
    gpa_gain: float
    course_id: int | None


class WarningOut(BaseModel):
    code: str
    level: str  # warning | near
    value: float
    limit: float
    label: str


class HonorsOut(BaseModel):
    retake_credits: int
    limit_credits: float
    over: bool


class NextSubjectOut(BaseModel):
    code: str
    title: str
    credits: int
    semester: int


class SummaryOut(BaseModel):
    program: str
    rules_source: str
    current_term: int
    year: int
    gpa: float | None
    classification: str | None
    graded_credits: int
    earned_credits: int
    debt_credits: int
    total_credits: int
    remaining_credits: int
    terms: list[TermOut]
    debts: list[DebtOut]
    improvements: list[ImprovementOut]
    warnings: list[WarningOut]
    honors: HonorsOut
    next_subjects: list[NextSubjectOut]


class RetakeIn(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    score10: float = Field(ge=0, le=10)


class SimulateIn(BaseModel):
    target_gpa: float | None = Field(default=None, ge=0, le=4)
    retakes: list[RetakeIn] = Field(default_factory=list, max_length=20)


class TargetOut(BaseModel):
    target_gpa: float
    remaining_credits: int
    needed_avg4: float | None
    needed_min10: float | None = None
    feasible: bool
    best_possible: float


class SimulateOut(BaseModel):
    applied: list[RetakeIn]
    gpa_before: float | None
    gpa_after: float | None
    classification_after: str | None
    earned_after: int
    target: TargetOut | None


class PlanSubjectOut(BaseModel):
    code: str
    title: str
    credits: int
    kind: str  # Học lại | Môn mới
    fee: int


class PlanOut(BaseModel):
    key: str  # saving | full
    label: str
    subjects: list[PlanSubjectOut]
    other_credits: int
    other_label: str
    credits: int
    fee: int
    load_per_term: int
    remaining_after: int
    terms_to_graduate: int


class ScholarshipConditionOut(BaseModel):
    label: str
    ok: bool
    value: str


class ScholarshipOut(BaseModel):
    name: str
    term: int
    eligible: bool
    conditions: list[ScholarshipConditionOut]


class FinanceOut(BaseModel):
    source: str
    currency: str
    price_per_credit: int
    retake_factor: float
    min_credits: int
    max_credits: int
    plans: list[PlanOut]
    fee_difference: int
    scholarship: ScholarshipOut | None
    payment_deadline: str
