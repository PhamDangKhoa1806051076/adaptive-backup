"""Việc AI lập lộ trình (task "plan"): dữ kiện code tính, hậu kiểm, dự phòng, lưu, API, phản hồi."""

import json
from copy import deepcopy

import pytest
from sqlalchemy import delete, select

from app.models.activity import PracticeSession
from app.models.ai import AiRun, LearningPlan, PlanItem
from app.models.content import Lesson, SkillPrerequisite, Unit
from app.models.user import User
from app.modules.ai import mastery, plan
from app.modules.ai.client import FakeClient
from app.modules.ai.queue import claim_next, enqueue
from app.modules.ai.runner import execute
from scripts import simulate_learners
from tests.test_ai import NOW, _login, learner, toeic  # noqa: F401


@pytest.fixture
def plan_clock(monkeypatch):
    """API /plans lấy ngày hôm nay theo đồng hồ thật; kế hoạch trong test lập theo NOW (cố định)
    nên các ngày của kế hoạch đã qua. Cho trang kế hoạch dùng cùng đồng hồ NOW."""
    from datetime import datetime as real_datetime

    from app.modules.plan import service as plan_service

    class Frozen(real_datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW if tz is None else NOW.astimezone(tz)

    monkeypatch.setattr(plan_service, "datetime", Frozen)


def _run(db, user, course, task="plan") -> AiRun:
    enqueue(db, user.id, course.id, task, "user_click")
    db.commit()
    return claim_next(db, now=NOW)


def _plan(db, user, course, client=None) -> AiRun:
    return execute(
        db, _run(db, user, course), client=client or FakeClient(default=plan.fake_reply), now=NOW
    )


def _skill(level="familiar", answers=10, rate=0.6, **kw) -> dict:
    return {
        "name": f"Kỹ năng {level}",
        "level": level,
        "answers": answers,
        "correct_rate": rate,
        "difficulties": plan.difficulties(level, False),
    } | kw


def _lesson(code, skill, done=False, level="familiar", minutes=20, too_hard=False) -> dict:
    allowed, notes = plan.lesson_allowed(done, level, too_hard)
    return {
        "code": code,
        "title": f"Bài {code}",
        "unit": "Chương 1",
        "min": minutes,
        "skills": [skill],
        "done": done,
        "level": level,
        "allowed": allowed,
        "notes": notes,
    }


def _data(candidates, skills, budget=30, review_first=False, locked=(), allowed=("yes",)) -> dict:
    return {
        "today": "2026-11-21",
        "course": {"code": "c", "subject": "Môn thử"},
        "goal": {"daily_minutes": budget, "days_left": 30, "target_percent": 80},
        "skills": skills,
        "candidates": candidates,
        "locked": list(locked),
        "behavior": [],
        "rules": {
            "today_max_items": 4,
            "practice_max_minutes": 20,
            "review_first": review_first,
            "notes": [],
        },
        "reference": {"need_minutes": 50, "allowed": list(allowed)},
    }


def _sample() -> dict:
    return _data(
        [
            _lesson("a_01", "a", done=True, level="attempted"),
            _lesson("b_01", "b", level="not_started"),
            _lesson("m_01", "m", level="mastered"),
        ],
        {
            "a": _skill("attempted", rate=0.3),
            "b": _skill("not_started", answers=0, rate=None),
            "m": _skill("mastered", answers=20, rate=0.9),
        },
        locked=[
            {
                "code": "z_01",
                "title": "Bài khóa",
                "min": 10,
                "skills": ["z"],
                "needs": ["q"],
                "done": False,
                "level": "not_started",
            }
        ],
    )


def _reply(
    lessons=None, today=None, on_track="yes", summary="Tuần này bạn ôn bài yếu trước."
) -> str:
    return json.dumps(
        {
            "lessons": lessons
            or [
                {"lesson": "a_01", "status": "review_urgent", "reason": "Kỹ năng còn yếu."},
                {"lesson": "b_01", "status": "continue", "reason": "Bài kế tiếp."},
                {"lesson": "m_01", "status": "skip_mastered", "reason": "Đã vững."},
            ],
            "today": today
            if today is not None
            else [
                {"kind": "review", "target": "a_01", "minutes": 15, "reason": "Ôn bài yếu."},
                {
                    "kind": "practice",
                    "target": "a",
                    "minutes": 10,
                    "difficulty": 1,
                    "reason": "Luyện.",
                },
            ],
            "on_track": on_track,
            "summary": summary,
        },
        ensure_ascii=False,
    )


# --- Code tính trạng thái được phép ----------------------------------------------------------


def test_lesson_allowed_follows_progress_and_level():
    assert plan.lesson_allowed(False, "not_started", False)[0] == ["continue"]
    assert plan.lesson_allowed(False, "mastered", False)[0] == ["continue", "skip_mastered"]
    assert plan.lesson_allowed(True, "attempted", False)[0][0] == "review_urgent"
    assert plan.lesson_allowed(True, "mastered", False)[0][0] == "skip_mastered"
    # Báo quá khó hoặc hiểu sai khái niệm: được ôn gấp
    assert "review_urgent" in plan.lesson_allowed(True, "proficient", True)[0]
    assert "review_urgent" in plan.lesson_allowed(True, "mastered", False, True)[0]
    # Đoán mò, làm vội: không luyện câu khó
    assert plan.difficulties("proficient", careful=True) == [2]
    assert plan.difficulties("mastered", careful=True) == [2]


# --- Hậu kiểm --------------------------------------------------------------------------------


def test_check_accepts_valid_plan_and_builds_week():
    data = _sample()
    result, errors = plan.check(_reply(), data)
    assert errors == []
    assert [x["lesson"] for x in result["lessons"]] == ["a_01", "b_01", "m_01", "z_01"]
    assert result["lessons"][-1]["status"] == "locked"  # bài chưa mở do code ghi
    assert len(result["days"]) == plan.WEEK_DAYS
    for day in result["days"]:
        assert sum(x["minutes"] for x in day) <= data["goal"]["daily_minutes"] or len(day) == 1
        keys = [(x["kind"], x["target"]) for x in day]
        assert len(keys) == len(set(keys))  # không lặp việc trong ngày
    week = [x for day in result["days"] for x in day]
    assert ("new_lesson", "b_01") in {(x["kind"], x["target"]) for x in week}
    assert all(x["target"] not in ("m_01", "z_01") for x in week)  # bỏ qua, chưa mở


@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        (
            _reply(
                lessons=[
                    {"lesson": "a_01", "status": "continue", "reason": "x"},
                    {"lesson": "b_01", "status": "continue", "reason": "x"},
                    {"lesson": "m_01", "status": "skip_mastered", "reason": "x"},
                ]
            ),
            "status 'continue' không được phép",
        ),
        (
            _reply(
                lessons=[{"lesson": "a_01", "status": "review_urgent", "reason": "x"}],
            ),
            "Còn thiếu trạng thái cho bài: b_01, m_01",
        ),
        (
            _reply(today=[{"kind": "new_lesson", "target": "z_01", "minutes": 10, "reason": "x"}]),
            "chưa mở",
        ),
        (
            _reply(today=[{"kind": "new_lesson", "target": "m_01", "minutes": 20, "reason": "x"}]),
            "đã chọn bỏ qua",
        ),
        (
            _reply(today=[{"kind": "practice", "target": "a_01", "minutes": 10, "reason": "x"}]),
            "mã kỹ năng",
        ),
        (_reply(today=[]), "today đang trống"),
        (_reply(on_track="no"), "on_track 'no' không hợp"),
    ],
)
def test_check_rejects_wrong_choices(reply, expected):
    result, errors = plan.check(reply, _sample())
    assert result is None
    assert any(expected in e for e in errors), errors


def test_check_fixes_mechanical_issues_itself():
    data = _sample()
    today = [
        {
            "kind": "new_lesson",
            "target": "b_01",
            "minutes": 99,
            "reason": "Học b_01 trong 99 phút.",
        },
        {"kind": "practice", "target": "a", "minutes": 12, "difficulty": 3, "reason": "Luyện."},
        {"kind": "practice", "target": "a", "minutes": 10, "difficulty": 1, "reason": "Lặp."},
        {"kind": "review", "target": "a_01", "minutes": 15, "reason": "Ôn."},
    ]
    result, errors = plan.check(_reply(today=today), data)
    assert errors == []
    first = result["days"][0]
    assert first[0]["minutes"] == 20  # số phút học bài lấy theo bài
    assert first[0]["reason"] == "Học bài mới."  # câu có số bịa (99) bị bỏ, mã bài đổi sang tên
    assert first[1]["minutes"] == 10 and first[1]["difficulty"] == 1
    assert sum(x["minutes"] for x in first) <= 30  # vượt quỹ thời gian: code bỏ việc sau
    assert any("lặp" in a for a in result["adjusted"])
    assert any("vượt 30 phút" in a for a in result["adjusted"])


def test_review_first_rule_moves_review_before_new_lesson():
    data = _sample()
    data["rules"]["review_first"] = True
    today = [
        {"kind": "new_lesson", "target": "b_01", "minutes": 20, "reason": "Học bài mới."},
        {"kind": "practice", "target": "a", "minutes": 10, "difficulty": 1, "reason": "Luyện."},
    ]
    result, errors = plan.check(_reply(today=today), data)
    assert errors == []
    assert result["days"][0][0]["kind"] == "practice"


def test_code_plan_passes_its_own_check():
    for data in (_sample(), _data([], {"a": _skill()})):
        result = plan.fallback(deepcopy(data))
        assert result["fallback"] is True
        assert result["days"][0] or not data["candidates"]


# --- Chạy, lưu, dự phòng ---------------------------------------------------------------------


def test_execute_saves_versioned_plan(db, toeic, learner):  # noqa: F811
    execute(db, _run(db, learner, toeic, "mastery"), FakeClient(default=mastery.fake_reply), NOW)
    run = _plan(db, learner, toeic)
    assert (run.status, run.prompt_version) == ("ok", plan.PROMPT_VERSION)
    first = db.scalar(select(LearningPlan).where(LearningPlan.run_id == run.id))
    assert first.version == 1 and first.is_current
    items = db.scalars(select(PlanItem).where(PlanItem.plan_id == first.id)).all()
    assert items and all(i.minutes > 0 for i in items)
    budget = run.input["goal"]["daily_minutes"]
    today = [i for i in items if i.day == NOW.date()]
    assert today and sum(i.minutes for i in today) <= max(budget, today[0].minutes)
    # mức lấy từ kết quả mastery của AI; prompt gọn cho máy chỉ có CPU
    assert run.input["skills"]["pos_noun"]["level"] in mastery.LEVELS
    assert sum(len(m["content"]) for m in plan.messages(run.input)) < 9000

    second = _plan(db, learner, toeic)
    db.refresh(first)
    assert not first.is_current
    assert db.scalar(select(LearningPlan).where(LearningPlan.run_id == second.id)).version == 2


def test_ai_failure_falls_back_to_code_plan(db, toeic, learner):  # noqa: F811
    run = _plan(db, learner, toeic, client=FakeClient(replies=["không phải JSON"] * 3))
    assert run.status == "fallback"
    assert run.errors  # vẫn ghi lỗi của AI để xem lại
    assert run.output["result"]["fallback"] is True
    assert db.scalar(select(LearningPlan).where(LearningPlan.run_id == run.id)).is_current


def test_prerequisites_lock_lessons_and_missing_ones_do_not_block(db, toeic):  # noqa: F811
    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    run = _run(db, user, toeic)
    data = plan.build_input(db, run, NOW)
    # Người mới: chỉ bài không cần nền được mở, các bài khác chờ kỹ năng nền
    open_codes = [c["code"] for c in data["candidates"] + data["auto"]]
    assert "pos_noun_01" in open_codes
    assert all(c["allowed"] == ["continue"] for c in data["candidates"])
    locked = {x["code"]: x for x in data["locked"]}
    assert "pos_adjective_01" in locked and locked["pos_adjective_01"]["needs"] == ["pos_noun"]
    enum = plan.schema(data)["properties"]["lessons"]["items"]["properties"]["lesson"]["enum"]
    assert not set(enum) & set(locked)
    assert len(data["candidates"]) <= plan.MAX_AI_LESSONS

    # Cả tuần: bài chưa mở được xếp sau bài nền, không bao giờ trước
    result = plan.fallback(deepcopy(data))
    week = [x["target"] for day in result["days"] for x in day if x["kind"] == "new_lesson"]
    assert "pos_adjective_01" in week
    assert week.index("pos_noun_01") < week.index("pos_adjective_01")

    # Dữ liệu khóa thiếu tiên quyết thì không chặn bài nào
    db.execute(delete(SkillPrerequisite))
    db.commit()
    assert plan.build_input(db, run, NOW)["locked"] == []


def run_lessons(db, course) -> list[int]:
    return db.scalars(
        select(Lesson.id)
        .join(Unit, Unit.id == Lesson.unit_id)
        .where(Unit.course_id == course.id, Lesson.status == "active")
    ).all()


# --- API -------------------------------------------------------------------------------------


def test_plan_api_feedback_and_teacher_view(client, db, toeic, learner, plan_clock):  # noqa: F811
    auth = _login(client, learner.email, simulate_learners.PASSWORD)
    url = f"/plans/current?course_id={toeic.id}"
    assert client.get(url, headers=auth).json()["state"] == "none"

    r = client.post(f"/plans/refresh?course_id={toeic.id}", headers=auth)
    assert r.status_code == 202 and r.json() == {"queued": True, "reason": "queued"}
    assert client.get(url, headers=auth).json()["pending"]
    execute(db, claim_next(db, now=NOW), client=FakeClient(default=plan.fake_reply), now=NOW)

    body = client.get(url, headers=auth).json()
    assert body["state"] == "ready" and body["source"] == "ai" and body["version"] == 1
    assert len(body["lessons"]) == len(run_lessons(db, toeic))
    assert {"review_urgent", "locked"} & {x["status"] for x in body["lessons"]}
    assert body["days"] and body["goal"]["daily_minutes"] > 0
    item = next(i for d in body["days"] for i in d["items"] if i["kind"] == "practice")
    assert item["skill_name"] and item["status"] == "todo"

    r = client.patch(f"/plans/items/{item['id']}", json={"status": "done"}, headers=auth)
    assert r.json()["item"]["status"] == "done" and not r.json()["replan_queued"]
    r = client.patch(f"/plans/items/{item['id']}", json={"status": "too_hard"}, headers=auth)
    assert r.json()["item"]["status"] == "skipped" and r.json()["replan_queued"]

    # Lần lập sau đọc phản hồi "quá khó"
    run = execute(db, claim_next(db, now=NOW), client=FakeClient(default=plan.fake_reply), now=NOW)
    skill = item["skill_name"]
    assert any(s.get("too_hard") for s in run.input["skills"].values() if s["name"] == skill)
    assert client.get(url, headers=auth).json()["version"] == 2

    other = _login(client, "hocvien@example.com", "hocvien123")
    assert (
        client.patch(
            f"/plans/items/{item['id']}", json={"status": "done"}, headers=other
        ).status_code
        == 404
    )
    teacher = _login(client, "giangvien@example.com", "giangvien123")
    t_url = f"/courses/{toeic.id}/learners/{learner.id}/plan"
    assert client.get(t_url, headers=teacher).json()["state"] == "ready"
    assert client.get(t_url, headers=auth).status_code == 403


def test_practice_from_plan_item_marks_done_and_replans(
    client,
    db,
    toeic,  # noqa: F811
    learner,  # noqa: F811
    plan_clock,
):
    _plan(db, learner, toeic)
    auth = _login(client, learner.email, simulate_learners.PASSWORD)
    body = client.get(f"/plans/current?course_id={toeic.id}", headers=auth).json()
    item = next(i for d in body["days"] for i in d["items"] if i["kind"] == "practice")
    r = client.post(
        "/practice/sessions",
        json={
            "course_id": toeic.id,
            "mode": "practice",
            "skill_id": item["skill_id"],
            "difficulty": item["difficulty"],
            "size": 3,
            "plan_item_id": item["id"],
        },
        headers=auth,
    )
    assert r.status_code == 201, r.text
    session = db.get(PracticeSession, r.json()["id"])
    assert (session.origin, session.plan_item_id) == ("ai_plan", item["id"])
    assert (
        client.post(f"/practice/sessions/{session.id}/finish", json={}, headers=auth).status_code
        == 200
    )
    db.expire_all()
    assert db.get(PlanItem, item["id"]).status == "done"
    queued = db.scalars(select(AiRun.task).where(AiRun.status == "queued")).all()
    assert "plan" in queued  # đã có lộ trình: nộp bài thì lập lại

    lesson_item = {"course_id": toeic.id, "mode": "practice", "skill_id": item["skill_id"]}
    bad = client.post(
        "/practice/sessions", json=lesson_item | {"plan_item_id": 999999}, headers=auth
    )
    assert bad.status_code == 404
