"""Luật lộ trình: từ trạng thái học của một người trong một môn, chọn việc nên làm tiếp.

Module thuần: không truy cập database, không gọi FastAPI, không tự lấy giờ hệ thống (nhận `now`).
Chỉ dùng enum ReasonCode từ app.models.path để mã lý do khớp với cột trong database.

Các luật xét từ trên xuống; gợi ý chính là luật đúng đầu tiên, lựa chọn khác lấy từ các luật
đúng tiếp theo, bỏ mục trùng:
1. RESUME        có phiên luyện tập đang mở trong môn.
2. STUCK         kỹ năng đang luyện bị kẹt hoặc người học bỏ qua bài giảng.
   RUSHING       kỹ năng bị làm quá nhanh (đoán mò): xem lại bài giảng.
3. REVIEW_DUE    có kỹ năng đến hạn ôn. Quá nhiều kỹ năng quá hạn thì lý do là REVIEW_FIRST
   (REVIEW_FIRST) và luật 5 không gợi ý bài giảng mới.
4. CONTINUE      kỹ năng đang luyện chưa thành thạo và chuỗi chưa đủ dài.
5. NEW_LESSON /  kỹ năng đã mở khóa, chưa thành thạo, yếu nhất; bài chưa mở thì xem bài,
   WEAKEST       đã mở thì luyện.
6. EARLY_REVIEW  không còn kỹ năng nào để học mới: ôn sớm kỹ năng có p thấp nhất.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from app.models.path import ReasonCode
from app.modules.analytics import flags
from app.modules.bkt import engine

Action = Literal["resume", "lesson", "practice"]


@dataclass(frozen=True)
class SkillState:
    skill_id: int
    name: str
    prerequisite_ids: tuple[int, ...]
    p: float  # p_init nếu chưa làm câu nào
    attempts: int
    correct: int
    lesson_id: int | None  # bài đang dùng có position nhỏ nhất của kỹ năng
    lesson_opened: bool
    lesson_completed: bool
    due_at: datetime | None  # từ skill_review; None là không có lịch ôn

    @property
    def mastered(self) -> bool:
        return engine.status(self.p, self.attempts) == "mastered"

    @property
    def wrong(self) -> int:
        return self.attempts - self.correct


@dataclass(frozen=True)
class OpenSession:
    id: int
    answered: int
    total: int


@dataclass(frozen=True)
class LearnerState:
    skills: tuple[SkillState, ...]
    open_session: OpenSession | None
    # Kỹ năng của các lượt trả lời gần nhất trong môn (khoảng 50), mới nhất đứng trước
    recent_skill_ids: tuple[int, ...]
    # Kỹ năng bị làm quá nhanh gần đây (analytics.flags.rushing_skill_ids)
    rushing_skill_ids: frozenset[int] = frozenset()


@dataclass(frozen=True)
class Suggestion:
    reason: ReasonCode
    action: Action
    skill_id: int | None
    lesson_id: int | None
    session_id: int | None


@dataclass(frozen=True)
class PolicyConfig:
    stuck_min_attempts: int = 10
    stuck_max_p: float = 0.5
    skip_lesson_min_attempts: int = 5
    skip_lesson_min_wrong: int = 3
    max_streak: int = 6
    overdue_grace_days: int = 2
    overdue_block_count: int = 3


DEFAULT_POLICY_CONFIG = PolicyConfig()


def is_stuck(skill: SkillState, cfg: PolicyConfig = DEFAULT_POLICY_CONFIG) -> bool:
    """Luyện nhiều mà năng lực không lên: ≥ stuck_min_attempts lượt và p < stuck_max_p."""
    return skill.attempts >= cfg.stuck_min_attempts and skill.p < cfg.stuck_max_p


def skipped_lesson(skill: SkillState, cfg: PolicyConfig = DEFAULT_POLICY_CONFIG) -> bool:
    """Lao vào luyện, sai nhiều mà chưa mở bài giảng của kỹ năng."""
    return (
        skill.lesson_id is not None
        and not skill.lesson_opened
        and skill.attempts >= cfg.skip_lesson_min_attempts
        and skill.wrong >= cfg.skip_lesson_min_wrong
    )


def skill_depths(skills: Mapping[int, SkillState]) -> dict[int, int]:
    """Độ sâu trong cây tiên quyết: 0 nếu không có tiên quyết, ngược lại 1 + max của tiên quyết.

    Tiên quyết không thuộc danh sách thì bỏ qua. Gặp vòng (dữ liệu sai) thì cạnh quay lại
    tính như không có, để không đệ quy mãi.
    """
    depths: dict[int, int] = {}
    visiting: set[int] = set()

    def depth(skill_id: int) -> int:
        if skill_id in depths:
            return depths[skill_id]
        if skill_id in visiting:
            return -1
        visiting.add(skill_id)
        prereqs = [p for p in skills[skill_id].prerequisite_ids if p in skills]
        value = 1 + max((depth(p) for p in prereqs), default=-1)
        visiting.discard(skill_id)
        depths[skill_id] = value
        return value

    for skill_id in skills:
        depth(skill_id)
    return depths


def current_skill_and_streak(
    recent_skill_ids: Iterable[int], skills: Mapping[int, SkillState]
) -> tuple[int | None, int]:
    """Kỹ năng đang luyện và độ dài chuỗi lượt liên tiếp trên nó.

    Lượt của kỹ năng đã thành thạo (thường là câu ôn) được bỏ qua, nên câu ôn chen giữa
    không cắt chuỗi.
    """
    current: int | None = None
    streak = 0
    for skill_id in recent_skill_ids:
        skill = skills.get(skill_id)
        if skill is None or skill.mastered:
            continue
        if current is None:
            current = skill_id
        elif skill_id != current:
            break
        streak += 1
    return current, streak


def unlocked_weakest_first(skills: Mapping[int, SkillState]) -> list[SkillState]:
    """Kỹ năng đã mở khóa (mọi tiên quyết trực tiếp đã thành thạo) mà chưa thành thạo.

    Xếp yếu nhất trước: p thấp hơn, hòa thì độ sâu nhỏ hơn, rồi id nhỏ hơn.
    Dùng cho luật 5 và để chọn kỹ năng dự phòng của phiên luyện thông minh.
    """
    depths = skill_depths(skills)
    unlocked = [
        s
        for s in skills.values()
        if not s.mastered and all(skills[p].mastered for p in s.prerequisite_ids if p in skills)
    ]
    return sorted(unlocked, key=lambda s: (s.p, depths[s.skill_id], s.skill_id))


def _practice(reason: ReasonCode, skill_id: int) -> Suggestion:
    return Suggestion(reason, "practice", skill_id, None, None)


def recommend(
    state: LearnerState,
    now: datetime,
    cfg: PolicyConfig = DEFAULT_POLICY_CONFIG,
    limit: int = 3,
) -> list[Suggestion]:
    """Return up to `limit` suggestions: the first is the main one, the rest are alternatives."""
    skills = {s.skill_id: s for s in state.skills}
    depths = skill_depths(skills)
    current_id, streak = current_skill_and_streak(state.recent_skill_ids, skills)
    current = skills[current_id] if current_id is not None else None

    def weakest_first(skill: SkillState) -> tuple[float, int, int]:
        return (skill.p, depths[skill.skill_id], skill.skill_id)

    candidates: list[Suggestion] = []

    # 1. RESUME
    if state.open_session is not None:
        candidates.append(
            Suggestion(ReasonCode.RESUME, "resume", None, None, state.open_session.id)
        )

    # 2. STUCK
    if current is not None and (is_stuck(current, cfg) or skipped_lesson(current, cfg)):
        if current.lesson_id is not None and not current.lesson_completed:
            candidates.append(
                Suggestion(ReasonCode.STUCK, "lesson", current.skill_id, current.lesson_id, None)
            )
        else:
            prereqs = [skills[p] for p in current.prerequisite_ids if p in skills]
            if prereqs:
                target = min(prereqs, key=weakest_first)
                candidates.append(_practice(ReasonCode.STUCK, target.skill_id))

    # 2b. RUSHING: kỹ năng làm quá nhanh có bài giảng, yếu nhất trước
    for skill in sorted(
        (skills[i] for i in state.rushing_skill_ids if i in skills), key=weakest_first
    ):
        if skill.lesson_id is not None:
            candidates.append(
                Suggestion(ReasonCode.RUSHING, "lesson", skill.skill_id, skill.lesson_id, None)
            )

    # 3. REVIEW_DUE / REVIEW_FIRST: quá hạn lâu nhất trước
    behavior = flags.BehaviorConfig(
        overdue_grace_days=cfg.overdue_grace_days, overdue_block_count=cfg.overdue_block_count
    )
    block_new = flags.review_first((s.due_at for s in state.skills), now, behavior)
    review_reason = ReasonCode.REVIEW_FIRST if block_new else ReasonCode.REVIEW_DUE
    due = [s for s in state.skills if s.due_at is not None and s.due_at <= now]
    for skill in sorted(due, key=lambda s: (s.due_at, s.skill_id)):
        candidates.append(_practice(review_reason, skill.skill_id))

    # 4. CONTINUE (kỹ năng đang luyện luôn chưa thành thạo, xem current_skill_and_streak)
    if current is not None and streak < cfg.max_streak:
        candidates.append(_practice(ReasonCode.CONTINUE, current.skill_id))

    # 5. NEW_LESSON / WEAKEST
    unlocked = unlocked_weakest_first(skills)
    if current is not None and streak >= cfg.max_streak and len(unlocked) > 1:
        unlocked = [s for s in unlocked if s.skill_id != current.skill_id]
    for skill in unlocked:
        if skill.lesson_id is not None and not skill.lesson_opened:
            if block_new:
                continue
            candidates.append(
                Suggestion(ReasonCode.NEW_LESSON, "lesson", skill.skill_id, skill.lesson_id, None)
            )
        else:
            candidates.append(_practice(ReasonCode.WEAKEST, skill.skill_id))

    # 6. EARLY_REVIEW: chỉ khi không còn kỹ năng nào để học mới
    if not unlocked:
        mastered = [s for s in state.skills if s.mastered]
        for skill in sorted(mastered, key=lambda s: (s.p, s.skill_id)):
            candidates.append(_practice(ReasonCode.EARLY_REVIEW, skill.skill_id))

    # Bỏ mục trùng (cùng loại việc, cùng kỹ năng, cùng bài), giữ mục của luật đứng trước
    result: list[Suggestion] = []
    seen: set[tuple[Action, int | None, int | None]] = set()
    for suggestion in candidates:
        key = (suggestion.action, suggestion.skill_id, suggestion.lesson_id)
        if key in seen:
            continue
        seen.add(key)
        result.append(suggestion)
        if len(result) == limit:
            break
    return result
