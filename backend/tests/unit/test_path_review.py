from datetime import UTC, datetime, timedelta

import pytest

from app.modules.path.review import ReviewConfig, ReviewState, next_review

NOW = datetime(2026, 11, 16, 12, 0, tzinfo=UTC)
MASTERED = 0.97
LEARNING = 0.80


def _state(interval: float = 1.0, due_in_days: float = 0.0, reps: int = 0) -> ReviewState:
    return ReviewState(
        interval_days=interval,
        due_at=NOW + timedelta(days=due_in_days),
        reps=reps,
        last_reviewed_at=None,
    )


@pytest.mark.parametrize("state", [None, _state(), _state(due_in_days=3)])
@pytest.mark.parametrize("is_correct", [True, False])
def test_below_threshold_has_no_schedule(state, is_correct):
    assert next_review(state, LEARNING, is_correct, NOW) is None


@pytest.mark.parametrize("is_correct", [True, False])
def test_first_mastery_starts_schedule_due_in_one_day(is_correct):
    result = next_review(None, MASTERED, is_correct, NOW)
    assert result == ReviewState(
        interval_days=1.0, due_at=NOW + timedelta(days=1), reps=0, last_reviewed_at=None
    )


def test_due_and_correct_grows_interval():
    result = next_review(_state(interval=1.0, due_in_days=-0.5), MASTERED, True, NOW)
    assert result == ReviewState(
        interval_days=2.5, due_at=NOW + timedelta(days=2.5), reps=1, last_reviewed_at=NOW
    )


def test_due_and_wrong_resets_interval():
    state = _state(interval=6.25, due_in_days=-1, reps=2)
    result = next_review(state, MASTERED, False, NOW)
    assert result == ReviewState(
        interval_days=1.0, due_at=NOW + timedelta(days=1), reps=0, last_reviewed_at=NOW
    )


@pytest.mark.parametrize("is_correct", [True, False])
def test_not_due_keeps_schedule(is_correct):
    state = _state(interval=2.5, due_in_days=0.25, reps=1)
    assert next_review(state, MASTERED, is_correct, NOW) == state


def test_due_exactly_now_counts_as_due():
    result = next_review(_state(interval=1.0, due_in_days=0), MASTERED, True, NOW)
    assert result is not None
    assert result.interval_days == 2.5
    assert result.last_reviewed_at == NOW


def test_correct_reviews_chain_intervals():
    state = next_review(None, MASTERED, True, NOW)
    intervals = [state.interval_days]
    for _ in range(2):
        state = next_review(state, MASTERED, True, state.due_at)
        intervals.append(state.interval_days)
    assert intervals == [1.0, 2.5, 6.25]
    assert state.reps == 2


def test_custom_config_is_used():
    cfg = ReviewConfig(first_interval_days=2.0, multiplier=3.0, mastery_threshold=0.9)
    first = next_review(None, 0.91, True, NOW, cfg)
    assert first.interval_days == 2.0
    second = next_review(first, 0.91, True, first.due_at, cfg)
    assert second.interval_days == 6.0
