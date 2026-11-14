import ast
from itertools import product
from pathlib import Path

import pytest

from app.modules.bkt import engine


def test_engine_has_no_framework_or_db_imports():
    """Engine must be 100% pure Python with zero SQLAlchemy, DB, or FastAPI imports."""
    source = Path(engine.__file__).read_text(encoding="utf-8")
    tree = ast.parse(source)

    imported_roots: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported_roots.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported_roots.add(node.module.split(".")[0])

    for forbidden in ("sqlalchemy", "fastapi", "psycopg", "alembic", "pydantic", "app"):
        assert forbidden not in imported_roots


def test_update_hand_calculated_examples():
    """Verify BKT update matches the hand-calculated reference examples within 0.001."""
    p_learn, p_guess, p_slip = 0.15, 0.20, 0.10

    # 3 consecutive correct answers starting from p_init = 0.20
    p1 = engine.update(0.20, True, p_learn=p_learn, p_guess=p_guess, p_slip=p_slip)
    assert p1 == pytest.approx(0.600, abs=1e-3)

    p2 = engine.update(p1, True, p_learn=p_learn, p_guess=p_guess, p_slip=p_slip)
    assert p2 == pytest.approx(0.890, abs=1e-3)

    p3 = engine.update(p2, True, p_learn=p_learn, p_guess=p_guess, p_slip=p_slip)
    assert p3 == pytest.approx(0.977, abs=1e-3)

    # Wrong answer from p_init = 0.20 -> ~0.176
    p_wrong = engine.update(0.20, False, p_learn=p_learn, p_guess=p_guess, p_slip=p_slip)
    assert p_wrong == pytest.approx(0.176, abs=1e-3)
    assert p_wrong < 0.20


def test_predict_correct_formula():
    p_guess, p_slip = 0.20, 0.10
    # 0.20 * 0.90 + 0.80 * 0.20 = 0.18 + 0.16 = 0.34
    assert engine.predict_correct(0.20, p_guess=p_guess, p_slip=p_slip) == pytest.approx(0.34)
    # 0.60 * 0.90 + 0.40 * 0.20 = 0.54 + 0.08 = 0.62
    assert engine.predict_correct(0.60, p_guess=p_guess, p_slip=p_slip) == pytest.approx(0.62)
    # At full mastery (1.0), probability of correct answer is 1 - p_slip = 0.90
    assert engine.predict_correct(1.0, p_guess=p_guess, p_slip=p_slip) == pytest.approx(0.90)
    # At zero mastery (0.0), probability of correct answer is p_guess = 0.20
    assert engine.predict_correct(0.0, p_guess=p_guess, p_slip=p_slip) == pytest.approx(0.20)


def test_status_classification():
    assert engine.status(0.20, attempts=0) == "not_started"
    assert engine.status(0.99, attempts=0) == "not_started"
    assert engine.status(0.50, attempts=-1) == "not_started"

    assert engine.status(0.0, attempts=1) == "learning"
    assert engine.status(0.9499, attempts=5) == "learning"

    assert engine.status(0.95, attempts=1) == "mastered"
    assert engine.status(0.977, attempts=3) == "mastered"
    assert engine.status(1.0, attempts=10) == "mastered"


def test_update_and_predict_always_stay_in_unit_interval():
    """Even on degenerate boundary probabilities (0 or 1), outputs stay in [0.0, 1.0]."""
    grid = product(
        [-0.5, 0.0, 0.2, 0.5, 0.95, 1.0, 1.5],  # p (kể cả giá trị ngoài [0, 1])
        [0.0, 0.15, 1.0],  # p_learn
        [0.0, 0.2, 1.0],  # p_guess
        [0.0, 0.1, 1.0],  # p_slip
        [True, False],  # correct
    )
    for p, p_learn, p_guess, p_slip, correct in grid:
        updated = engine.update(p, correct, p_learn=p_learn, p_guess=p_guess, p_slip=p_slip)
        predicted = engine.predict_correct(p, p_guess=p_guess, p_slip=p_slip)
        case = (p, p_learn, p_guess, p_slip, correct)
        assert 0.0 <= updated <= 1.0, case
        assert 0.0 <= predicted <= 1.0, case
