"""Luật lộ trình theo cờ hành vi: RUSHING và REVIEW_FIRST."""

from app.models.path import ReasonCode
from app.modules.path.policy import LearnerState, recommend
from tests.unit.test_path_policy import NOW, mastered, skill


def test_rushing_skill_suggests_its_lesson_after_stuck():
    s1 = skill(1, p=0.4, attempts=6, correct=3, opened=True)
    s2 = skill(2, p=0.3, attempts=4, correct=2, opened=True)
    state = LearnerState(
        skills=(s1, s2), open_session=None, recent_skill_ids=(1,), rushing_skill_ids=frozenset({1})
    )
    first = recommend(state, NOW)[0]
    assert (first.reason, first.action, first.lesson_id) == (ReasonCode.RUSHING, "lesson", 101)


def test_rushing_skill_without_lesson_is_ignored():
    s1 = skill(1, p=0.4, attempts=6, correct=3, lesson=False)
    state = LearnerState(
        skills=(s1,), open_session=None, recent_skill_ids=(1,), rushing_skill_ids=frozenset({1})
    )
    assert all(s.reason != ReasonCode.RUSHING for s in recommend(state, NOW))


def test_three_overdue_reviews_block_new_lessons():
    overdue = [mastered(i, due_in_days=-3 - i) for i in (1, 2, 3)]
    new = skill(4)  # đã mở khóa, bài chưa mở
    state = LearnerState(skills=(*overdue, new), open_session=None, recent_skill_ids=())
    result = recommend(state, NOW, limit=5)
    assert [s.reason for s in result] == [ReasonCode.REVIEW_FIRST] * 3
    assert all(s.reason != ReasonCode.NEW_LESSON for s in result)
    assert [s.skill_id for s in result[:3]] == [3, 2, 1]


def test_two_overdue_reviews_keep_normal_order():
    overdue = [mastered(i, due_in_days=-3) for i in (1, 2)]
    state = LearnerState(skills=(*overdue, skill(4)), open_session=None, recent_skill_ids=())
    reasons = [s.reason for s in recommend(state, NOW)]
    assert reasons == [ReasonCode.REVIEW_DUE, ReasonCode.REVIEW_DUE, ReasonCode.NEW_LESSON]
