from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from app.models.path import ReasonCode
from app.modules.path.policy import (
    LearnerState,
    OpenSession,
    PolicyConfig,
    SkillState,
    Suggestion,
    current_skill_and_streak,
    is_stuck,
    recommend,
    skill_depths,
    skipped_lesson,
)

NOW = datetime(2026, 11, 16, 12, 0, tzinfo=UTC)
MASTERED_P = 0.97


def skill(
    skill_id: int,
    *,
    prereqs: tuple[int, ...] = (),
    p: float = 0.2,
    attempts: int = 0,
    correct: int = 0,
    lesson: bool = True,
    opened: bool = False,
    completed: bool = False,
    due_in_days: float | None = None,
) -> SkillState:
    return SkillState(
        skill_id=skill_id,
        name=f"Skill {skill_id}",
        prerequisite_ids=prereqs,
        p=p,
        attempts=attempts,
        correct=correct,
        lesson_id=100 + skill_id if lesson else None,
        lesson_opened=opened,
        lesson_completed=completed,
        due_at=NOW + timedelta(days=due_in_days) if due_in_days is not None else None,
    )


def mastered(skill_id: int, **kwargs) -> SkillState:
    kwargs.setdefault("attempts", 3)
    kwargs.setdefault("correct", 3)
    kwargs.setdefault("opened", True)
    kwargs.setdefault("completed", True)
    kwargs.setdefault("p", MASTERED_P)
    return skill(skill_id, **kwargs)


def state(*skills: SkillState, recent: tuple[int, ...] = (), open_session=None) -> LearnerState:
    return LearnerState(skills=skills, open_session=open_session, recent_skill_ids=recent)


def reasons(suggestions: list[Suggestion]) -> list[tuple[ReasonCode, int | None]]:
    return [(s.reason, s.skill_id) for s in suggestions]


# --- Hai điều kiện của luật STUCK (phần E dùng lại) ---


@pytest.mark.parametrize(
    ("attempts", "p", "expected"),
    [(9, 0.3, False), (10, 0.3, True), (10, 0.5, False), (10, 0.49, True)],
)
def test_is_stuck_boundaries(attempts, p, expected):
    assert is_stuck(skill(1, attempts=attempts, p=p)) is expected


@pytest.mark.parametrize(
    ("attempts", "correct", "opened", "has_lesson", "expected"),
    [
        (5, 3, False, True, False),  # sai 2
        (5, 2, False, True, True),  # sai 3
        (4, 0, False, True, False),  # chưa đủ 5 lượt
        (5, 2, True, True, False),  # đã mở bài
        (5, 2, False, False, False),  # kỹ năng không có bài giảng
    ],
)
def test_skipped_lesson_boundaries(attempts, correct, opened, has_lesson, expected):
    s = skill(1, attempts=attempts, correct=correct, opened=opened, lesson=has_lesson)
    assert skipped_lesson(s) is expected


# --- Định nghĩa: kỹ năng đang luyện, chuỗi, độ sâu ---


def test_streak_skips_attempts_of_mastered_skills():
    skills = {1: skill(1, attempts=5), 2: mastered(2), 3: skill(3, attempts=1)}
    # mới nhất trước: 1, 1, (ôn 2), 1, 3
    assert current_skill_and_streak((1, 1, 2, 1, 3), skills) == (1, 3)


def test_no_current_skill_without_unmastered_attempts():
    skills = {2: mastered(2)}
    assert current_skill_and_streak((2, 2), skills) == (None, 0)
    assert current_skill_and_streak((), skills) == (None, 0)


def test_depths_follow_prerequisites_and_survive_cycles():
    skills = {1: skill(1), 2: skill(2, prereqs=(1,)), 3: skill(3, prereqs=(1, 2))}
    assert skill_depths(skills) == {1: 0, 2: 1, 3: 2}

    cyclic = {1: skill(1, prereqs=(2,)), 2: skill(2, prereqs=(1,))}
    assert set(skill_depths(cyclic)) == {1, 2}  # không đệ quy mãi


# --- Luật 1: RESUME ---


def test_open_session_comes_first():
    result = recommend(state(skill(1), open_session=OpenSession(id=7, answered=2, total=10)), NOW)
    assert result[0] == Suggestion(ReasonCode.RESUME, "resume", None, None, 7)
    assert result[1].reason == ReasonCode.NEW_LESSON


# --- Luật 2: STUCK ---


def test_stuck_with_unfinished_lesson_suggests_lesson():
    s = skill(2, prereqs=(1,), attempts=10, correct=2, p=0.3, opened=True)
    result = recommend(state(mastered(1), s, recent=(2,) * 10), NOW)
    assert result[0] == Suggestion(ReasonCode.STUCK, "lesson", 2, 102, None)


def test_stuck_with_finished_lesson_suggests_weakest_prerequisite():
    s = skill(3, prereqs=(1, 2), attempts=10, correct=2, p=0.3, opened=True, completed=True)
    prereq_a = mastered(1, p=0.99)
    prereq_b = mastered(2, p=0.96)
    result = recommend(state(prereq_a, prereq_b, s, recent=(3,) * 10), NOW)
    assert result[0] == Suggestion(ReasonCode.STUCK, "practice", 2, None, None)


def test_stuck_without_prerequisites_falls_through_to_next_rule():
    s = skill(1, attempts=10, correct=2, p=0.3, opened=True, completed=True)
    result = recommend(state(s, recent=(1,) * 4), NOW)
    assert reasons(result)[0] == (ReasonCode.CONTINUE, 1)


def test_skipped_lesson_suggests_the_lesson():
    s = skill(1, attempts=5, correct=2, p=0.4)
    result = recommend(state(s, skill(2), recent=(1,) * 5), NOW)
    assert result[0] == Suggestion(ReasonCode.STUCK, "lesson", 1, 101, None)


# --- Luật 3: REVIEW_DUE ---


def test_due_at_equal_now_is_due_and_most_overdue_comes_first():
    result = recommend(
        state(
            mastered(1, due_in_days=0),
            mastered(2, due_in_days=-2),
            mastered(3, due_in_days=1),
            skill(4),
        ),
        NOW,
    )
    assert reasons(result)[:2] == [(ReasonCode.REVIEW_DUE, 2), (ReasonCode.REVIEW_DUE, 1)]
    assert (ReasonCode.REVIEW_DUE, 3) not in reasons(result)


# --- Luật 4 và 5: CONTINUE, NEW_LESSON / WEAKEST ---


def test_streak_five_continues_streak_six_moves_on():
    current = skill(1, attempts=6, correct=3, p=0.6, opened=True)
    other = skill(2, p=0.7, opened=True)

    five = recommend(state(current, other, recent=(1,) * 5), NOW)
    assert reasons(five)[0] == (ReasonCode.CONTINUE, 1)

    six = recommend(state(current, other, recent=(1,) * 6), NOW)
    assert reasons(six)[0] == (ReasonCode.WEAKEST, 2)
    assert all(s.skill_id != 1 for s in six)


def test_streak_six_keeps_current_skill_when_it_is_the_only_one_left():
    current = skill(1, attempts=6, correct=3, p=0.6, opened=True)
    result = recommend(state(current, recent=(1,) * 6), NOW)
    assert reasons(result) == [(ReasonCode.WEAKEST, 1)]


def test_locked_skill_is_not_suggested():
    result = recommend(state(skill(1, p=0.5, opened=True), skill(2, prereqs=(1,), p=0.1)), NOW)
    assert all(s.skill_id != 2 for s in result)


def test_new_learner_gets_new_lesson_of_root_skill_with_tie_breaks():
    # p bằng nhau: độ sâu nhỏ hơn trước, rồi id nhỏ hơn
    skills = (
        skill(5),
        skill(3),
        skill(4, prereqs=(3,)),
    )
    result = recommend(state(*skills), NOW)
    assert result[0] == Suggestion(ReasonCode.NEW_LESSON, "lesson", 3, 103, None)
    assert reasons(result) == [(ReasonCode.NEW_LESSON, 3), (ReasonCode.NEW_LESSON, 5)]


def test_opened_lesson_gives_weakest_instead_of_new_lesson():
    result = recommend(state(skill(1, opened=True), skill(2, p=0.3)), NOW)
    assert result[0] == Suggestion(ReasonCode.WEAKEST, "practice", 1, None, None)


def test_skill_without_lesson_gives_weakest():
    result = recommend(state(skill(1, lesson=False)), NOW)
    assert reasons(result) == [(ReasonCode.WEAKEST, 1)]


# --- Luật 6: EARLY_REVIEW ---


def test_all_mastered_nothing_due_gives_early_review_lowest_p_first():
    result = recommend(
        state(
            mastered(1, p=0.99, due_in_days=3),
            mastered(2, p=0.96, due_in_days=5),
        ),
        NOW,
    )
    assert reasons(result) == [(ReasonCode.EARLY_REVIEW, 2), (ReasonCode.EARLY_REVIEW, 1)]


def test_no_early_review_while_something_is_left_to_learn():
    result = recommend(state(mastered(1, due_in_days=3), skill(2, prereqs=(1,))), NOW)
    assert ReasonCode.EARLY_REVIEW not in {s.reason for s in result}


# --- Lựa chọn khác ---


def test_alternatives_are_distinct_and_at_most_two():
    current = skill(1, attempts=3, correct=2, p=0.5, opened=True)
    result = recommend(
        state(current, skill(2, p=0.3, opened=True), skill(3), recent=(1,) * 3),
        NOW,
    )
    # CONTINUE 1 là chính; luật 5 xếp kỹ năng 3 (p 0,2) trước kỹ năng 2 (p 0,3);
    # WEAKEST 1 đứng sau và trùng việc với CONTINUE 1 nên không được lấy
    assert reasons(result) == [
        (ReasonCode.CONTINUE, 1),
        (ReasonCode.NEW_LESSON, 3),
        (ReasonCode.WEAKEST, 2),
    ]
    keys = {(s.action, s.skill_id, s.lesson_id) for s in result}
    assert len(keys) == len(result) == 3


def test_limit_and_custom_config():
    current = skill(1, attempts=3, correct=2, p=0.5, opened=True)
    st = state(current, skill(2), recent=(1,) * 3)
    assert len(recommend(st, NOW, limit=1)) == 1

    strict = PolicyConfig(max_streak=3)
    assert reasons(recommend(st, NOW, strict))[0] == (ReasonCode.NEW_LESSON, 2)


def test_result_is_deterministic():
    skills = tuple(skill(i, p=0.2) for i in range(1, 6))
    first = recommend(state(*skills), NOW)
    assert all(recommend(state(*reversed(skills)), NOW) == first for _ in range(3))


def test_empty_subject_gives_no_suggestion():
    assert recommend(state(), NOW) == []


def test_unknown_prerequisite_does_not_lock_skill():
    result = recommend(state(replace(skill(1), prerequisite_ids=(999,))), NOW)
    assert reasons(result) == [(ReasonCode.NEW_LESSON, 1)]
