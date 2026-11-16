import random
from datetime import UTC, datetime, timedelta

import pytest

from app.modules.path.selection import (
    QuestionInfo,
    SelectionConfig,
    select_questions,
    target_difficulty,
)

NOW = datetime(2026, 11, 16, 12, 0, tzinfo=UTC)
MAIN, FALLBACK, REVIEW_A, REVIEW_B = 1, 2, 3, 4


def q(
    qid: int,
    skill_id: int,
    *,
    difficulty: int = 2,
    passage: int | None = None,
    attempted_days_ago: float | None = None,
    previous: bool = False,
) -> QuestionInfo:
    return QuestionInfo(
        id=qid,
        skill_id=skill_id,
        passage_id=passage,
        code=f"Q{qid:03d}",
        difficulty=difficulty,
        last_attempted_at=NOW - timedelta(days=attempted_days_ago)
        if attempted_days_ago is not None
        else None,
        in_previous_session=previous,
    )


def bank(skill_id: int, start: int, count: int = 5, **kwargs) -> list[QuestionInfo]:
    return [q(start + i, skill_id, **kwargs) for i in range(count)]


def pick(questions, main, review=(), p=None, size=10, seed=0, cfg=None):
    p_by_skill = p or {}
    kwargs = {"cfg": cfg} if cfg else {}
    return select_questions(
        questions, main, review, p_by_skill, size, random.Random(seed), **kwargs
    )


def skills_of(ids, questions):
    by_id = {x.id: x.skill_id for x in questions}
    return [by_id[i] for i in ids]


@pytest.mark.parametrize(("p", "expected"), [(0.0, 1), (0.39, 1), (0.4, 2), (0.69, 2), (0.7, 3)])
def test_target_difficulty_thresholds(p, expected):
    assert target_difficulty(p) == expected


def test_review_questions_fill_positions_3_6_9():
    questions = bank(MAIN, 100, 10) + bank(REVIEW_A, 200) + bank(REVIEW_B, 300)
    ids = pick(questions, [MAIN], [REVIEW_A, REVIEW_B], size=9)
    skills = skills_of(ids, questions)
    assert len(ids) == 9
    assert [i for i, s in enumerate(skills, start=1) if s != MAIN] == [3, 6, 9]
    assert skills[2] == REVIEW_A and skills[5] == REVIEW_B and skills[8] == REVIEW_A


def test_without_review_skills_all_questions_are_main_or_fallback():
    questions = bank(MAIN, 100) + bank(FALLBACK, 200) + bank(REVIEW_A, 300)
    ids = pick(questions, [MAIN, FALLBACK], [], size=9)
    assert set(skills_of(ids, questions)) <= {MAIN, FALLBACK}
    assert len(ids) == 9


@pytest.mark.parametrize(("p", "difficulty"), [(0.2, 1), (0.5, 2), (0.9, 3)])
def test_difficulty_follows_mastery(p, difficulty):
    questions = [q(1, MAIN, difficulty=1), q(2, MAIN, difficulty=2), q(3, MAIN, difficulty=3)]
    ids = pick(questions, [MAIN], p={MAIN: p}, size=1)
    assert ids == [difficulty]


def test_unattempted_before_attempted_and_oldest_attempt_first():
    questions = [
        q(1, MAIN, attempted_days_ago=1),
        q(2, MAIN, attempted_days_ago=5),
        q(3, MAIN),
    ]
    assert pick(questions, [MAIN], size=3) == [3, 2, 1]


def test_previous_session_questions_only_when_nothing_else_left():
    questions = [q(1, MAIN, previous=True), q(2, MAIN, attempted_days_ago=1), q(3, MAIN)]
    assert pick(questions, [MAIN], size=2) == [3, 2]
    assert pick(questions, [MAIN], size=3)[-1] == 1


def test_main_skill_runs_out_then_first_fallback_fills():
    questions = bank(MAIN, 100) + bank(FALLBACK, 200) + bank(5, 300)
    ids = pick(questions, [MAIN, FALLBACK, 5], size=10)
    assert skills_of(ids, questions) == [MAIN] * 5 + [FALLBACK] * 5


def test_review_questions_fill_when_main_and_fallback_run_out():
    questions = bank(MAIN, 100, 2) + bank(REVIEW_A, 200, 5)
    ids = pick(questions, [MAIN], [REVIEW_A], size=6)
    assert skills_of(ids, questions) == [MAIN, MAIN, REVIEW_A, REVIEW_A, REVIEW_A, REVIEW_A]


def test_short_session_when_bank_is_too_small():
    questions = bank(MAIN, 100, 3)
    assert len(pick(questions, [MAIN], size=10)) == 3
    assert pick([], [MAIN], size=10) == []


def test_part6_cluster_stays_whole_in_code_order_and_skips_when_too_big():
    cluster = [q(13, MAIN, passage=7), q(11, MAIN, passage=7), q(12, MAIN, passage=7)]
    questions = cluster + [q(1, MAIN, attempted_days_ago=3)]

    ids = pick(questions, [MAIN], size=4)
    assert ids[:3] == [11, 12, 13]  # cụm chưa làm đứng trước câu đã làm, đi trọn theo mã

    # Còn 2 chỗ: cụm 3 câu không vừa nên bị bỏ, lấy câu lẻ
    assert pick(questions, [MAIN], size=2) == [1]


def test_review_slot_never_takes_a_cluster():
    questions = bank(MAIN, 100) + [
        q(201, REVIEW_A, passage=9),
        q(202, REVIEW_A, passage=9),
    ]
    ids = pick(questions, [MAIN], [REVIEW_A], size=5)
    assert skills_of(ids, questions) == [MAIN] * 5


def test_cluster_shared_by_two_skills_is_served_once():
    shared = [q(10, MAIN, passage=3), q(11, FALLBACK, passage=3)]
    ids = pick(shared + bank(FALLBACK, 200, 2), [MAIN, FALLBACK], size=10)
    assert len(ids) == len(set(ids)) == 4


def test_no_duplicates_and_same_seed_same_result():
    questions = (
        bank(MAIN, 100, 6)
        + bank(FALLBACK, 200, 6)
        + bank(REVIEW_A, 300, 4)
        + [q(400 + i, MAIN, passage=1) for i in range(3)]
    )
    first = pick(questions, [MAIN, FALLBACK], [REVIEW_A], size=15, seed=42)
    assert len(first) == len(set(first))
    assert pick(questions, [MAIN, FALLBACK], [REVIEW_A], size=15, seed=42) == first


def test_custom_review_every():
    questions = bank(MAIN, 100, 10) + bank(REVIEW_A, 200)
    ids = pick(questions, [MAIN], [REVIEW_A], size=8, cfg=SelectionConfig(review_every=4))
    skills = skills_of(ids, questions)
    assert [i for i, s in enumerate(skills, start=1) if s == REVIEW_A] == [4, 8]
