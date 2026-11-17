"""Cờ hành vi: phát hiện đoán mò, làm quá nhanh, bỏ dở phiên, học dồn, quá hạn ôn.

Module thuần: không truy cập database, không gọi FastAPI, không tự lấy giờ hệ thống (nhận `now`).
Mỗi cờ đổi một quyết định của hệ thống:
- đoán mò (từng lượt): lượt không cập nhật BKT và lịch ôn (practice/service.submit_answer);
- làm quá nhanh (kỹ năng): gợi ý RUSHING, xem lại bài giảng (path/policy);
- bỏ dở phiên: phiên luyện thông minh kế tiếp ngắn lại (practice/service.create_session);
- quá hạn ôn: gợi ý REVIEW_FIRST, tạm dừng bài mới (path/policy);
- học dồn: chỉ hiện ở trang Tiến độ, kế hoạch học (G2) sẽ dùng.
"""

from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta


@dataclass(frozen=True)
class BehaviorConfig:
    rapid_min_ms: int = 3000
    rapid_fraction: float = 0.10
    rapid_min_samples: int = 20
    rapid_default_single_ms: int = 4000
    rapid_default_passage_ms: int = 8000
    rushing_window: int = 10
    rushing_min_rate: float = 0.3
    abandon_idle_minutes: int = 30
    abandon_lookback: int = 3
    abandon_min_count: int = 2
    abandon_short_size: int = 5
    cram_window_days: int = 14
    cram_min_attempts: int = 30
    cram_min_share: float = 0.6
    cram_max_active_days: int = 2
    overdue_grace_days: int = 2
    overdue_block_count: int = 3


DEFAULT_BEHAVIOR_CONFIG = BehaviorConfig()


# --- Đoán mò (từng lượt) ---


def rapid_threshold_ms(
    median_ms: float | None,
    samples: int,
    in_passage: bool,
    cfg: BehaviorConfig = DEFAULT_BEHAVIOR_CONFIG,
) -> int:
    """Ngưỡng đoán mò của một câu.

    Câu đã có đủ lượt trả lời bình thường: max(rapid_min_ms, rapid_fraction × trung vị).
    Chưa đủ: ngưỡng mặc định theo loại câu (câu theo đoạn văn cần đọc nhiều hơn).
    """
    if median_ms is not None and samples >= cfg.rapid_min_samples:
        return max(cfg.rapid_min_ms, round(cfg.rapid_fraction * median_ms))
    return cfg.rapid_default_passage_ms if in_passage else cfg.rapid_default_single_ms


def is_rapid_guess(time_spent_ms: int, answered: bool, threshold_ms: int) -> bool:
    """Có chọn đáp án và trả lời nhanh hơn ngưỡng. Câu bỏ qua không tính là đoán mò."""
    return answered and time_spent_ms < threshold_ms


def rushing_skill_ids(
    recent: Iterable[tuple[int, bool]],
    cfg: BehaviorConfig = DEFAULT_BEHAVIOR_CONFIG,
) -> frozenset[int]:
    """Kỹ năng có tỉ lệ đoán mò ≥ rushing_min_rate trong rushing_window lượt gần nhất của nó.

    `recent` là (skill_id, is_rapid_guess), mới nhất trước. Kỹ năng chưa đủ rushing_window lượt
    thì xét trên số lượt đang có, nhưng phải có ít nhất 3 lượt đoán mò.
    """
    per_skill: dict[int, list[bool]] = {}
    for skill_id, rapid in recent:
        flags = per_skill.setdefault(skill_id, [])
        if len(flags) < cfg.rushing_window:
            flags.append(rapid)
    result = set()
    for skill_id, flags in per_skill.items():
        rapid_count = sum(flags)
        if rapid_count >= 3 and rapid_count / len(flags) >= cfg.rushing_min_rate:
            result.add(skill_id)
    return frozenset(result)


# --- Bỏ dở phiên ---


def is_abandoned(
    answered: int,
    total: int,
    finished_at: datetime | None,
    last_activity_at: datetime,
    now: datetime,
    cfg: BehaviorConfig = DEFAULT_BEHAVIOR_CONFIG,
) -> bool:
    """Phiên còn câu chưa làm và đã kết thúc (bị đóng khi mở phiên mới) hoặc bỏ không quá lâu.

    `last_activity_at` là giờ trả lời câu cuối, hoặc giờ bắt đầu nếu chưa trả lời câu nào.
    """
    if answered >= total:
        return False
    if finished_at is not None:
        return True
    return now - last_activity_at >= timedelta(minutes=cfg.abandon_idle_minutes)


def should_shorten_session(
    recent_abandoned: Sequence[bool],
    cfg: BehaviorConfig = DEFAULT_BEHAVIOR_CONFIG,
) -> bool:
    """Trong abandon_lookback phiên luyện thông minh gần nhất (mới trước) có ≥ abandon_min_count
    phiên bỏ dở."""
    return sum(recent_abandoned[: cfg.abandon_lookback]) >= cfg.abandon_min_count


# --- Học dồn ---


def is_cramming(
    attempt_days: Iterable[date],
    cfg: BehaviorConfig = DEFAULT_BEHAVIOR_CONFIG,
) -> bool:
    """Ngày (theo giờ địa phương) của các lượt trong cram_window_days ngày qua.

    Học dồn: ≥ cram_min_attempts lượt, ≤ cram_max_active_days ngày có học, và ngày nhiều nhất
    chiếm ≥ cram_min_share số lượt.
    """
    per_day = Counter(attempt_days)
    total = sum(per_day.values())
    if total < cfg.cram_min_attempts or len(per_day) > cfg.cram_max_active_days:
        return False
    return max(per_day.values()) / total >= cfg.cram_min_share


# --- Quá hạn ôn ---


def overdue_count(
    due_ats: Iterable[datetime | None],
    now: datetime,
    cfg: BehaviorConfig = DEFAULT_BEHAVIOR_CONFIG,
) -> int:
    """Số kỹ năng quá hạn ôn hơn overdue_grace_days ngày."""
    limit = now - timedelta(days=cfg.overdue_grace_days)
    return sum(1 for due in due_ats if due is not None and due < limit)


def review_first(
    due_ats: Iterable[datetime | None],
    now: datetime,
    cfg: BehaviorConfig = DEFAULT_BEHAVIOR_CONFIG,
) -> bool:
    """Quá nhiều kỹ năng quá hạn: ôn trước, tạm dừng bài mới."""
    return overdue_count(due_ats, now, cfg) >= cfg.overdue_block_count
