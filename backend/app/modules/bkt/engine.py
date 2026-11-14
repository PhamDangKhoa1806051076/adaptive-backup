"""Pure Bayesian Knowledge Tracing (BKT) engine.

Module này hoàn toàn thuần túy toán học, không phụ thuộc SQLAlchemy, DB hay FastAPI.
"""

from typing import Literal

MasteryStatus = Literal["not_started", "learning", "mastered"]
MASTERY_THRESHOLD = 0.95


def _clamp(value: float) -> float:
    return min(1.0, max(0.0, float(value)))


def update(
    p: float,
    correct: bool,
    p_learn: float,
    p_guess: float,
    p_slip: float,
) -> float:
    """Update mastery probability p(L) after observing a single attempt outcome."""
    p = _clamp(p)
    p_learn = _clamp(p_learn)
    p_guess = _clamp(p_guess)
    p_slip = _clamp(p_slip)

    if correct:
        numerator = p * (1.0 - p_slip)
        denominator = numerator + (1.0 - p) * p_guess
    else:
        numerator = p * p_slip
        denominator = numerator + (1.0 - p) * (1.0 - p_guess)

    posterior = p if denominator <= 0.0 else numerator / denominator
    p_next = posterior + (1.0 - posterior) * p_learn
    return _clamp(p_next)


def predict_correct(p: float, p_guess: float, p_slip: float) -> float:
    """Predict the probability of answering the next question on this skill correctly."""
    p = _clamp(p)
    p_guess = _clamp(p_guess)
    p_slip = _clamp(p_slip)
    predicted = p * (1.0 - p_slip) + (1.0 - p) * p_guess
    return _clamp(predicted)


def status(p: float, attempts: int) -> MasteryStatus:
    """Classify mastery status based on current p(L) and attempt count."""
    if attempts <= 0:
        return "not_started"
    if p >= MASTERY_THRESHOLD:
        return "mastered"
    return "learning"
