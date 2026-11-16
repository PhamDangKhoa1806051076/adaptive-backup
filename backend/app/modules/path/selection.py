"""Chọn câu cho phiên luyện thông minh (adaptive).

Module thuần: không truy cập database, nhận `rng` từ ngoài để test lặp lại được.

Cách chọn:
- Đơn vị chọn là một câu lẻ, hoặc trọn một cụm Part 6 (cùng đoạn văn, xếp theo mã câu).
  Cụm thuộc kỹ năng X nếu có ít nhất một câu của X; độ khó cụm là trung bình các câu.
- Độ khó mục tiêu theo p của kỹ năng: p < 0,4 → 1, p < 0,7 → 2, còn lại → 3.
- Trong một kỹ năng, xếp: không thuộc phiên trước → chưa làm → làm lâu nhất → độ khó gần
  mục tiêu nhất → ngẫu nhiên.
- Lắp phiên: lấy từ kỹ năng chính, hết thì sang kỹ năng dự phòng kế tiếp. Cứ sau
  (review_every - 1) câu chính thì chèn 1 câu ôn (chỉ câu lẻ), xoay vòng các kỹ năng ôn.
  Hết cả chính lẫn dự phòng thì lấy thêm câu ôn; vẫn thiếu thì trả phiên ngắn hơn size.
"""

import random
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime


@dataclass(frozen=True)
class QuestionInfo:
    id: int
    skill_id: int
    passage_id: int | None
    code: str
    difficulty: int  # 1–3
    last_attempted_at: datetime | None  # None = người học chưa từng làm câu này
    in_previous_session: bool


@dataclass(frozen=True)
class SelectionConfig:
    review_every: int = 3  # cứ 2 câu chính thì 1 câu ôn: câu ôn ở vị trí 3, 6, 9…
    easy_below: float = 0.4  # p < 0,4 → độ khó 1
    medium_below: float = 0.7  # p < 0,7 → độ khó 2, còn lại 3


DEFAULT_SELECTION_CONFIG = SelectionConfig()


def target_difficulty(p: float, cfg: SelectionConfig = DEFAULT_SELECTION_CONFIG) -> int:
    if p < cfg.easy_below:
        return 1
    if p < cfg.medium_below:
        return 2
    return 3


@dataclass
class _Unit:
    questions: list[QuestionInfo]
    tiebreak: float
    skill_ids: set[int] = field(init=False)

    def __post_init__(self) -> None:
        self.skill_ids = {q.skill_id for q in self.questions}

    @property
    def ids(self) -> list[int]:
        return [q.id for q in self.questions]

    @property
    def size(self) -> int:
        return len(self.questions)

    @property
    def is_single(self) -> bool:
        return self.size == 1

    @property
    def difficulty(self) -> float:
        return sum(q.difficulty for q in self.questions) / self.size

    @property
    def in_previous_session(self) -> bool:
        return any(q.in_previous_session for q in self.questions)

    @property
    def never_attempted(self) -> bool:
        return all(q.last_attempted_at is None for q in self.questions)

    @property
    def last_attempted_at(self) -> datetime | None:
        times = [q.last_attempted_at for q in self.questions if q.last_attempted_at is not None]
        return max(times, default=None)


def _build_units(questions: Sequence[QuestionInfo], rng: random.Random) -> list[_Unit]:
    singles: list[list[QuestionInfo]] = []
    clusters: dict[int, list[QuestionInfo]] = defaultdict(list)
    # Sắp theo id để cùng dữ liệu và cùng seed luôn ra cùng kết quả
    for q in sorted(questions, key=lambda q: q.id):
        if q.passage_id is None:
            singles.append([q])
        else:
            clusters[q.passage_id].append(q)
    groups = singles + [sorted(c, key=lambda q: q.code) for _, c in sorted(clusters.items())]
    return [_Unit(questions=g, tiebreak=rng.random()) for g in groups]


def _rank_key(unit: _Unit, target: int) -> tuple:
    last = unit.last_attempted_at
    return (
        unit.in_previous_session,  # câu của phiên trước để sau cùng
        not unit.never_attempted,  # câu chưa làm trước
        last.timestamp() if last is not None else 0.0,  # làm lâu nhất trước
        abs(unit.difficulty - target),  # gần độ khó mục tiêu
        unit.tiebreak,
    )


def select_questions(
    questions: Sequence[QuestionInfo],
    main_skills: Sequence[int],
    review_skills: Sequence[int],
    p_by_skill: Mapping[int, float],
    size: int,
    rng: random.Random,
    cfg: SelectionConfig = DEFAULT_SELECTION_CONFIG,
) -> list[int]:
    """Return question ids in serving order.

    main_skills: kỹ năng chính đứng đầu, rồi các kỹ năng dự phòng theo thứ tự ưu tiên.
    review_skills: kỹ năng đến hạn ôn, quá hạn lâu nhất trước.
    """
    units = _build_units(questions, rng)
    used: set[int] = set()  # id(unit) đã chọn; một cụm có thể thuộc nhiều kỹ năng

    def ranked(skill_id: int, *, singles_only: bool) -> list[_Unit]:
        target = target_difficulty(p_by_skill.get(skill_id, 0.0), cfg)
        pool = [u for u in units if skill_id in u.skill_ids and (u.is_single or not singles_only)]
        return sorted(pool, key=lambda u: _rank_key(u, target))

    main_order = list(dict.fromkeys(main_skills))
    review_order = [s for s in dict.fromkeys(review_skills) if s not in set(main_order)]
    main_ranked = {s: ranked(s, singles_only=False) for s in main_order}
    review_ranked = {s: ranked(s, singles_only=True) for s in review_order}

    def next_main(remaining: int) -> _Unit | None:
        for skill_id in main_order:
            for unit in main_ranked[skill_id]:
                if id(unit) not in used and unit.size <= remaining:
                    return unit
        return None

    review_turn = 0

    def next_review() -> _Unit | None:
        nonlocal review_turn
        for offset in range(len(review_order)):
            skill_id = review_order[(review_turn + offset) % len(review_order)]
            for unit in review_ranked[skill_id]:
                if id(unit) not in used:
                    review_turn = (review_turn + offset + 1) % len(review_order)
                    return unit
        return None

    picked: list[int] = []
    main_since_review = 0
    reviews_left = bool(review_order)
    while len(picked) < size:
        remaining = size - len(picked)
        unit: _Unit | None = None
        if reviews_left and main_since_review >= cfg.review_every - 1:
            unit = next_review()
            if unit is None:
                reviews_left = False
            else:
                main_since_review = 0
        if unit is None:
            unit = next_main(remaining)
            if unit is not None:
                main_since_review += unit.size
        if unit is None and reviews_left:
            unit = next_review()  # hết câu chính và dự phòng: lấp bằng câu ôn
            if unit is None:
                reviews_left = False
        if unit is None:
            break
        used.add(id(unit))
        picked.extend(unit.ids)
    return picked
