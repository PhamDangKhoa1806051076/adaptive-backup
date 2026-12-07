"""Đọc quy tắc học vụ và chương trình đào tạo từ data/advising.

Dữ liệu mẫu: trường khác chỉ cần sửa file JSON, không sửa code.
"""

import json
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

ADVISING_DIR = Path(__file__).resolve().parents[4] / "data" / "advising"


@dataclass(frozen=True)
class Grade:
    letter: str
    min10: float
    point4: float


@dataclass(frozen=True)
class Rules:
    source: str
    grade_scale: tuple[Grade, ...]  # điểm cao trước
    pass_min10: float
    retake_policy: str  # best: lấy điểm cao nhất | latest: lấy lần học sau cùng
    improve_below_point4: float  # môn đạt nhưng dưới mức này thì gợi ý cải thiện
    improve_target_point4: float  # mức giả định khi tính lợi ích cải thiện
    credits_per_year: int
    classification: tuple[tuple[str, float], ...]  # (nhãn, GPA tối thiểu), cao trước
    term_gpa_first: float
    term_gpa: float
    cumulative_gpa_by_year: tuple[float, ...]
    failed_ratio_in_term: float
    debt_credits: int
    near_margin: float
    honors_retake_ratio: float

    def grade(self, score10: float) -> Grade:
        s = round(score10 + 1e-9, 1)
        for g in self.grade_scale:
            if s >= g.min10:
                return g
        return self.grade_scale[-1]

    def passed(self, score10: float) -> bool:
        return round(score10 + 1e-9, 1) >= self.pass_min10

    def classify(self, gpa: float) -> str:
        for label, low in self.classification:
            if gpa >= low:
                return label
        return self.classification[-1][0]

    def min10_for(self, point4: float) -> float:
        """Điểm thang 10 thấp nhất để đạt mức điểm thang 4 này."""
        ok = [g.min10 for g in self.grade_scale if g.point4 >= point4]
        return min(ok) if ok else 10.0


@dataclass(frozen=True)
class Subject:
    code: str
    title: str
    credits: int
    semester: int
    required: bool
    prerequisites: tuple[str, ...]
    course: str | None = None  # course.code của khóa ôn trong hệ thống


@dataclass(frozen=True)
class Curriculum:
    program: str
    total_credits: int
    subjects: dict[str, Subject] = field(default_factory=dict)

    def dependents(self, code: str) -> list[str]:
        """Mọi môn cần (trực tiếp hoặc gián tiếp) môn này làm tiên quyết, theo thứ tự học kỳ."""
        out: set[str] = set()
        frontier = [code]
        while frontier:
            cur = frontier.pop()
            for s in self.subjects.values():
                if cur in s.prerequisites and s.code not in out:
                    out.add(s.code)
                    frontier.append(s.code)
        return sorted(out, key=lambda c: (self.subjects[c].semester, c))


def parse_rules(raw: dict) -> Rules:
    w = raw["warning"]
    scale = sorted(
        (Grade(g["letter"], float(g["min10"]), float(g["point4"])) for g in raw["grade_scale"]),
        key=lambda g: -g.min10,
    )
    cls = sorted(
        ((c["label"], float(c["min"])) for c in raw["classification"]), key=lambda c: -c[1]
    )
    policy = raw.get("retake_policy", "best")
    if policy not in ("best", "latest"):
        raise ValueError(f"retake_policy không hợp lệ: {policy}")
    return Rules(
        source=raw.get("source", ""),
        grade_scale=tuple(scale),
        pass_min10=float(raw["pass_min10"]),
        retake_policy=policy,
        improve_below_point4=float(raw["improve_below_point4"]),
        improve_target_point4=float(raw["improve_target_point4"]),
        credits_per_year=int(raw["credits_per_year"]),
        classification=tuple(cls),
        term_gpa_first=float(w["term_gpa_first"]),
        term_gpa=float(w["term_gpa"]),
        cumulative_gpa_by_year=tuple(float(x) for x in w["cumulative_gpa_by_year"]),
        failed_ratio_in_term=float(w["failed_ratio_in_term"]),
        debt_credits=int(w["debt_credits"]),
        near_margin=float(w["near_margin"]),
        honors_retake_ratio=float(raw["honors_retake_ratio"]),
    )


def parse_curriculum(raw: dict) -> Curriculum:
    subjects: dict[str, Subject] = {}
    for s in raw["subjects"]:
        code = s["code"].strip().upper()
        subjects[code] = Subject(
            code=code,
            title=s["title"],
            credits=int(s["credits"]),
            semester=int(s["semester"]),
            required=bool(s.get("required", True)),
            prerequisites=tuple(p.strip().upper() for p in s.get("prerequisites", [])),
            course=s.get("course"),
        )
    for s in subjects.values():
        missing = [p for p in s.prerequisites if p not in subjects]
        if missing:
            raise ValueError(f"Môn {s.code} có tiên quyết không có trong chương trình: {missing}")
    return Curriculum(raw["program"], int(raw["total_credits"]), subjects)


@lru_cache(maxsize=1)
def load_rules(path: Path = ADVISING_DIR / "rules.json") -> Rules:
    return parse_rules(json.loads(path.read_text(encoding="utf-8")))


@lru_cache(maxsize=1)
def load_curriculum(path: Path = ADVISING_DIR / "curriculum.json") -> Curriculum:
    return parse_curriculum(json.loads(path.read_text(encoding="utf-8")))
