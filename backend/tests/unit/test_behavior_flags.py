"""Cờ hành vi và chỉ số tuần (hàm thuần trong app/modules/analytics)."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.modules.analytics import flags, metrics

NOW = datetime(2026, 11, 18, 5, 0, tzinfo=UTC)  # 12:00 giờ Việt Nam
VN = ZoneInfo("Asia/Ho_Chi_Minh")
CFG = flags.DEFAULT_BEHAVIOR_CONFIG


# --- Đoán mò ---


def test_threshold_uses_default_until_enough_samples():
    assert flags.rapid_threshold_ms(30_000, 19, in_passage=False) == 4000
    assert flags.rapid_threshold_ms(None, 0, in_passage=True) == 8000


def test_threshold_is_fraction_of_median_with_floor():
    assert flags.rapid_threshold_ms(50_000, 20, in_passage=False) == 5000
    # 10% của 20 s là 2 s, thấp hơn sàn 3 s
    assert flags.rapid_threshold_ms(20_000, 40, in_passage=False) == 3000


def test_rapid_guess_needs_an_answer():
    assert flags.is_rapid_guess(1500, answered=True, threshold_ms=4000)
    assert not flags.is_rapid_guess(4000, answered=True, threshold_ms=4000)
    # Bỏ qua câu không phải đoán mò
    assert not flags.is_rapid_guess(500, answered=False, threshold_ms=4000)


def test_rushing_counts_only_last_window_per_skill():
    # Kỹ năng 1: 3/10 lượt gần nhất đoán mò. Lượt thứ 11 trở đi không xét.
    recent = [(1, True)] * 3 + [(1, False)] * 7 + [(1, True)] * 5
    # Kỹ năng 2: 2/2 đoán mò nhưng chưa đủ 3 lượt đoán mò
    recent += [(2, True), (2, True)]
    # Kỹ năng 3: 3/12 lượt, chỉ 2 lượt đoán mò trong 10 lượt gần nhất
    recent += [(3, False)] * 8 + [(3, True)] * 2 + [(3, True)]
    assert flags.rushing_skill_ids(recent) == frozenset({1})


# --- Bỏ dở ---


def test_abandoned_when_closed_or_idle_with_questions_left():
    started = NOW - timedelta(hours=1)
    assert flags.is_abandoned(3, 10, NOW - timedelta(minutes=5), started, NOW)
    assert flags.is_abandoned(3, 10, None, NOW - timedelta(minutes=30), NOW)
    assert not flags.is_abandoned(3, 10, None, NOW - timedelta(minutes=29), NOW)
    assert not flags.is_abandoned(10, 10, NOW, started, NOW)


def test_shorten_after_two_of_last_three_abandoned():
    assert flags.should_shorten_session([True, False, True, False])
    assert not flags.should_shorten_session([True, False, False, True])
    assert not flags.should_shorten_session([True])


# --- Học dồn ---


def test_cramming_one_heavy_day():
    days = [date(2026, 11, 10)] * 25 + [date(2026, 11, 14)] * 5
    assert flags.is_cramming(days)


def test_not_cramming_when_spread_or_too_few():
    spread = [date(2026, 11, d) for d in range(5, 11) for _ in range(6)]
    assert not flags.is_cramming(spread)
    assert not flags.is_cramming([date(2026, 11, 10)] * 29)


# --- Quá hạn ôn ---


def test_overdue_counts_only_past_grace():
    due = [NOW - timedelta(days=3), NOW - timedelta(days=2, hours=1), NOW - timedelta(days=1), None]
    assert flags.overdue_count(due, NOW) == 2
    assert not flags.review_first(due, NOW)
    assert flags.review_first(due + [NOW - timedelta(days=10)], NOW)


# --- Chỉ số ---


def row(hours_ago: float, correct=True, answered=True, ms=20_000, rapid=False):
    return metrics.AttemptRow(NOW - timedelta(hours=hours_ago), correct, answered, ms, rapid)


def test_period_metrics():
    rows = [
        row(1, ms=30_000),
        row(2, correct=False, ms=10_000),
        row(3, correct=False, ms=1_000, rapid=True),
        row(4, correct=False, answered=False, ms=500),
        row(30, ms=600_000),  # hôm qua, tính tối đa 120 s
    ]
    m = metrics.period_metrics(rows, VN, sessions=2, abandoned_sessions=1)
    assert m.active_days == 2
    assert m.minutes == round((30_000 + 10_000 + 1_000 + 500 + 120_000) / 60_000)
    assert m.questions == 5
    assert m.accuracy == 2 / 4
    assert m.median_time_ms == 30_000  # 10 s, 30 s, 600 s
    assert m.rapid_guess_rate == 1 / 4
    assert (m.sessions, m.abandoned_sessions) == (2, 1)


def test_period_metrics_empty():
    m = metrics.period_metrics([], VN)
    assert (m.questions, m.accuracy, m.median_time_ms, m.rapid_guess_rate) == (0, None, None, None)


def test_daily_minutes_uses_local_day():
    # 17:30 UTC ngày 17 là 00:30 ngày 18 giờ Việt Nam
    late = metrics.AttemptRow(
        datetime(2026, 11, 17, 17, 30, tzinfo=UTC), True, True, 120_000, False
    )
    days = metrics.daily_minutes([late], date(2026, 11, 17), 2, VN)
    assert days == [(date(2026, 11, 17), 0), (date(2026, 11, 18), 2)]
