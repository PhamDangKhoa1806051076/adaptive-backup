"""Đọc dữ liệu tuyển sinh MẪU từ data/admissions (ngành, tổ hợp, quy tắc ưu tiên, câu sở thích).

Trường khác chỉ cần sửa file JSON, không sửa code. Vector sở thích của từng ngành lấy từ
data/tracks/tracks.json qua mã định hướng ('track') để dùng chung 7 chiều với trang Định hướng.
"""

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.modules.advising.rules import ADVISING_DIR

DATA_DIR = ADVISING_DIR.parent
ADMISSIONS_DIR = DATA_DIR / "admissions"
TRACKS_FILE = DATA_DIR / "tracks" / "tracks.json"
METHOD_THPT = "thpt"  # phương thức công cụ đối chiếu điểm dùng (thang 30)


@dataclass(frozen=True)
class Program:
    code: str
    track: str
    title: str
    summary: str
    careers: tuple[str, ...]
    combos: tuple[str, ...]
    quota: int
    cutoffs: dict[str, dict[int, float]]  # phương thức -> năm -> điểm chuẩn
    vector: tuple[float, ...]  # 7 chiều sở thích (từ tracks.json)


@dataclass(frozen=True)
class Option:
    code: str
    label: str
    points: float


@dataclass(frozen=True)
class Catalog:
    source: str
    rules_source: str
    years: tuple[int, ...]
    methods: dict[str, dict]
    programs: tuple[Program, ...]
    combos: dict[str, tuple[str, ...]]  # mã tổ hợp -> 3 môn
    areas: tuple[Option, ...]
    groups: tuple[Option, ...]
    taper_from: float
    max_total: float
    high_margin: float
    low_margin: float
    dimensions: tuple[str, ...]
    questions: tuple[str, ...]

    def program(self, code: str) -> Program | None:
        return next((p for p in self.programs if p.code == code), None)


def _options(raw: list[dict]) -> tuple[Option, ...]:
    return tuple(Option(o["code"], o["label"], float(o["points"])) for o in raw)


def parse_catalog(programs: dict, combos: dict, rules: dict, tracks: dict) -> Catalog:
    combo_map = {c["code"]: tuple(c["subjects"]) for c in combos["combos"]}
    if any(len(s) != 3 for s in combo_map.values()):
        raise ValueError("Mỗi tổ hợp phải có đúng 3 môn")
    vectors = {t["code"]: tuple(float(x) for x in t["vector"]) for t in tracks["tracks"]}
    dims = tuple(rules["interest_dimensions"])
    questions = tuple(rules["interest_questions"])
    if len(questions) != len(dims):
        raise ValueError("Số câu sở thích phải bằng số chiều vector")
    years = tuple(int(y) for y in programs["years"])
    out = []
    for p in programs["programs"]:
        bad = [c for c in p["combos"] if c not in combo_map]
        if bad:
            raise ValueError(f"Ngành {p['code']} có tổ hợp không có trong combos.json: {bad}")
        if p["track"] not in vectors:
            raise ValueError(f"Ngành {p['code']} có track không có trong tracks.json: {p['track']}")
        if len(vectors[p["track"]]) != len(dims):
            raise ValueError(f"Vector của track {p['track']} không đủ {len(dims)} chiều")
        cutoffs = {
            m: {int(y): float(v) for y, v in by_year.items()} for m, by_year in p["cutoffs"].items()
        }
        if METHOD_THPT not in cutoffs:
            raise ValueError(f"Ngành {p['code']} thiếu điểm chuẩn phương thức {METHOD_THPT}")
        out.append(
            Program(
                code=p["code"],
                track=p["track"],
                title=p["title"],
                summary=p["summary"],
                careers=tuple(p.get("careers", [])),
                combos=tuple(p["combos"]),
                quota=int(p["quota"]),
                cutoffs=cutoffs,
                vector=vectors[p["track"]],
            )
        )
    chance = rules["chance"]
    return Catalog(
        source=programs.get("source", ""),
        rules_source=rules.get("source", ""),
        years=years,
        methods=programs["methods"],
        programs=tuple(out),
        combos=combo_map,
        areas=_options(rules["priority_areas"]),
        groups=_options(rules["priority_groups"]),
        taper_from=float(rules["priority_taper_from"]),
        max_total=float(rules["max_total"]),
        high_margin=float(chance["high_margin"]),
        low_margin=float(chance["low_margin"]),
        dimensions=dims,
        questions=questions,
    )


def _read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_catalog(base: Path = ADMISSIONS_DIR, tracks_file: Path = TRACKS_FILE) -> Catalog:
    return parse_catalog(
        _read(base / "programs.json"),
        _read(base / "combos.json"),
        _read(base / "rules.json"),
        _read(tracks_file),
    )
