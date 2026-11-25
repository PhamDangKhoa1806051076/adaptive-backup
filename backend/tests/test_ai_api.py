"""API phân tích hành vi: tiến độ câu, nghỉ học lâu, phản hồi, học viên cần chú ý."""

import json
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import event, func, select

from app.models.activity import Attempt, LearnerGoal
from app.models.ai import AiRun, BehaviorInsight
from app.models.content import Course, Skill
from app.models.user import Enrollment, User
from app.modules.ai import behavior, service
from app.modules.ai.queue import claim_next
from app.modules.ai.runner import execute
from app.modules.ai.worker import run_one
from app.modules.profile.builder import build_profile
from scripts import seed, simulate_learners
from tests.conftest import engine

BY_KEY = {p.key: p for p in simulate_learners.PERSONAS}


def _login(client, email, password=simulate_learners.PASSWORD):
    r = client.post("/auth/login", data={"username": email, "password": password})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def toeic(db):
    seed.seed(db)
    return db.scalar(select(Course).where(Course.code == "toeic"))


def _simulate(db, *keys) -> dict[str, User]:
    """Học viên mẫu tính tới hôm nay (API dùng giờ thật)."""
    users = simulate_learners.simulate(db, "toeic", personas=tuple(BY_KEY[k] for k in keys))
    db.query(AiRun).delete()
    db.commit()
    return users


@pytest.fixture
def learner(db, toeic) -> User:
    return _simulate(db, "doanmo")["doanmo"]


@pytest.fixture
def auth(client, learner):
    return _login(client, learner.email)


@pytest.fixture
def teacher(client, toeic):
    return _login(client, "giangvien@example.com", "giangvien123")


def _analyze(db, user, course) -> AiRun:
    """Một lần phân tích thật qua luồng nền với AI giả."""
    db.add(AiRun(user_id=user.id, course_id=course.id, task="behavior", trigger="session_end"))
    db.commit()
    return run_one(db)


def _get(client, course, auth):
    return client.get(f"/insights/behavior?course_id={course.id}", headers=auth).json()


# --- Tiến độ câu -------------------------------------------------------------------------------


def test_answer_progress_is_live_and_matches_profile(client, db, toeic, learner, auth):
    r = _get(client, toeic, auth)
    profile = build_profile(db, learner.id, toeic.id)
    assert (r["state"], r["min_answers"]) == ("none", behavior.MIN_ANSWERS)
    assert r["answers_count"] == profile["behavior"]["answers"] > 10


def test_answers_older_than_30_days_do_not_count(db, toeic, learner):
    later = datetime.now(UTC) + timedelta(days=40)
    assert service.count_answers(db, learner.id, toeic.id, later) == 0


def test_result_stays_when_later_run_has_too_little_data(client, db, toeic, learner, auth):
    _analyze(db, learner, toeic)
    before = _get(client, toeic, auth)
    assert before["state"] == "ready"
    db.add(AiRun(user_id=learner.id, course_id=toeic.id, task="behavior", trigger="session_end"))
    db.commit()
    later = datetime.now(UTC) + timedelta(days=40)
    run = execute(db, claim_next(db), now=later)
    assert run.output["insufficient_data"] is True
    after = _get(client, toeic, auth)
    assert after["state"] == "ready" and after["summary"] == before["summary"]
    assert after["analyzed_until"] == before["analyzed_until"]


def test_results_of_older_prompt_versions_are_still_readable(client, db, toeic, learner, auth):
    old = AiRun(
        user_id=learner.id,
        course_id=toeic.id,
        task="behavior",
        trigger="session_end",
        status="ok",
        model="cũ",
        input={"behavior": {}},
        output={"result": {"insights": [], "summary": "Nhận xét cũ."}, "tokens": {}},
        finished_at=datetime.now(UTC),
    )
    db.add(old)
    db.flush()
    db.add(
        BehaviorInsight(
            run_id=old.id,
            user_id=learner.id,
            course_id=toeic.id,
            kind="inactive",
            severity="high",
            summary="Nghỉ lâu.",
            evidence={},
        )
    )
    db.commit()
    r = _get(client, toeic, auth)
    assert (r["state"], r["summary"]) == ("ready", "Nhận xét cũ.")
    assert r["changes"] == [] and r["dismissed_signals"] == [] and r["deferred"] == []
    assert r["insights"][0]["cause"] is None and r["insights"][0]["suggestion"] is None


# --- Xin phân tích lại -------------------------------------------------------------------------


def test_refresh_reasons(client, db, toeic, learner, auth, teacher):
    url = f"/insights/behavior/refresh?course_id={toeic.id}"

    def refresh():
        return client.post(url, headers=auth).json()

    assert refresh() == {"queued": True, "reason": "queued"}
    assert refresh() == {"queued": False, "reason": "already_pending"}
    r = _get(client, toeic, auth)
    assert (r["state"], r["pending"]) == ("none", True)
    t_url = f"/courses/{toeic.id}/learners/{learner.id}/insights/behavior"
    assert client.get(t_url, headers=teacher).json()["pending"] is True
    assert client.get(t_url, headers=auth).status_code == 403

    running = claim_next(db)
    assert refresh() == {"queued": False, "reason": "already_pending"}
    execute(db, running)
    assert refresh() == {"queued": False, "reason": "up_to_date"}

    # Có dữ liệu mới thì được phân tích lại
    noun = db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))
    body = {"course_id": toeic.id, "mode": "practice", "skill_id": noun.id}
    client.post("/practice/sessions", json=body, headers=auth)
    assert refresh() == {"queued": True, "reason": "queued"}


def test_refresh_after_failure_or_feedback_is_allowed(client, db, toeic, learner, auth):
    url = f"/insights/behavior/refresh?course_id={toeic.id}"
    _analyze(db, learner, toeic)
    assert client.post(url, headers=auth).json()["reason"] == "up_to_date"
    insight = _get(client, toeic, auth)["insights"][0]
    client.patch(
        f"/insights/behavior/{insight['id']}/feedback",
        json={"feedback": "disagree", "reason_code": "already_fixed"},
        headers=auth,
    )
    assert client.post(url, headers=auth).json()["reason"] == "queued"
    run = claim_next(db)
    run.status = "failed"
    db.commit()
    assert client.post(url, headers=auth).json()["reason"] == "queued"


def test_refresh_with_too_little_data_creates_no_run(client, db, toeic):
    auth = _login(client, "hocvien@example.com", "hocvien123")
    r = client.post(f"/insights/behavior/refresh?course_id={toeic.id}", headers=auth)
    assert r.status_code == 202
    assert r.json() == {"queued": False, "reason": "insufficient_data"}
    assert db.scalar(select(func.count()).select_from(AiRun)) == 0


# --- Nghỉ học lâu ------------------------------------------------------------------------------


def test_inactivity_is_shown_without_ai(client, db, toeic, teacher):
    user = _simulate(db, "bohoc")["bohoc"]
    alert = _get(client, toeic, _login(client, user.email))["inactivity_alert"]
    assert alert["days_inactive"] == 9 and alert["days_left"] == 18
    assert "9 ngày" in alert["message"]
    t_url = f"/courses/{toeic.id}/learners/{user.id}/insights/behavior"
    assert client.get(t_url, headers=teacher).json()["inactivity_alert"] == alert
    assert db.scalar(select(func.count()).select_from(AiRun)) == 0


def test_inactivity_starts_at_five_days_and_ends_after_one_answer(client, db, toeic):
    user = _simulate(db, "bohoc")["bohoc"]

    def alert(now):
        return service.inactivity_alerts(db, toeic.id, [user.id], now).get(user.id)

    last = db.scalar(select(func.max(Attempt.answered_at)))
    assert alert(last + timedelta(days=4)) is None
    assert alert(last + timedelta(days=5)).days_inactive == 5
    auth = _login(client, user.email)
    noun = db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))
    body = {"course_id": toeic.id, "mode": "practice", "skill_id": noun.id}
    client.post("/practice/sessions", json=body, headers=auth)
    assert _get(client, toeic, auth)["inactivity_alert"] is None


@pytest.mark.parametrize("case", ["dropped", "completed", "exam_passed", "never_started"])
def test_no_inactivity_alert_when_it_makes_no_sense(client, db, toeic, case):
    user = _simulate(db, "bohoc")["bohoc"]
    if case == "never_started":
        user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    elif case == "exam_passed":
        db.scalar(select(LearnerGoal).where(LearnerGoal.user_id == user.id)).exam_date = date(
            2020, 1, 1
        )
    else:
        db.scalar(select(Enrollment).where(Enrollment.user_id == user.id)).status = case
    db.commit()
    assert service.inactivity_alerts(db, toeic.id, [user.id]) == {}


# --- Thay đổi so tuần trước --------------------------------------------------------------------


def test_changes_are_written_by_code(client, db, toeic, learner, auth):
    run = _analyze(db, learner, toeic)
    run.input = run.input | {
        "week": {
            "rapid_guess_rate": {
                "prev": 0.46,
                "now": 0.2,
                "n_prev": 30,
                "n_now": 25,
                "trend": "down",
                "better": True,
            },
            "hint_rate": {
                "prev": 0.1,
                "now": 0.3,
                "n_prev": 30,
                "n_now": 25,
                "trend": "up",
                "better": None,
            },
        }
    }
    db.commit()
    first, second = sorted(_get(client, toeic, auth)["changes"], key=lambda c: c["text"])[::-1]
    texts = {c["text"]: c["direction"] for c in (first, second)}
    assert texts == {"Tỉ lệ đoán mò: 46% → 20%": "improved", "Tỉ lệ mở gợi ý: 10% → 30%": None}


# --- Phản hồi ----------------------------------------------------------------------------------


def test_learner_can_answer_back_on_own_insight(client, db, toeic, learner, auth):
    _analyze(db, learner, toeic)
    insight = _get(client, toeic, auth)["insights"][0]
    assert insight["user_feedback"] is None
    url = f"/insights/behavior/{insight['id']}/feedback"
    r = client.patch(
        url,
        json={"feedback": "disagree", "reason_code": "special_reason", "note": "  mình bận "},
        headers=auth,
    )
    assert r.status_code == 200
    got = _get(client, toeic, auth)["insights"][0]
    assert (got["user_feedback"], got["feedback_reason_code"], got["feedback_note"]) == (
        "disagree",
        "special_reason",
        "mình bận",
    )
    client.patch(url, json={"feedback": "agree", "reason_code": "unclear"}, headers=auth)
    got = _get(client, toeic, auth)["insights"][0]
    assert (got["user_feedback"], got["feedback_reason_code"]) == ("agree", None)


def test_feedback_is_limited_to_owner_and_valid_values(client, db, toeic, learner, auth, teacher):
    _analyze(db, learner, toeic)
    insight = _get(client, toeic, auth)["insights"][0]
    url = f"/insights/behavior/{insight['id']}/feedback"
    ok = {"feedback": "agree"}
    other = _login(client, "hocvien@example.com", "hocvien123")
    assert client.patch(url, json=ok, headers=other).status_code == 404
    assert client.patch(url, json=ok, headers=teacher).status_code == 404
    assert client.patch(url, json=ok).status_code == 401
    assert client.patch(url[:-9] + "999/feedback", json=ok, headers=auth).status_code == 404
    for bad in (
        {"feedback": "maybe"},
        {"feedback": "disagree", "reason_code": "tự do"},
        {"feedback": "disagree", "note": "x" * 201},
    ):
        assert client.patch(url, json=bad, headers=auth).status_code == 422


# --- Học viên cần chú ý ------------------------------------------------------------------------


@pytest.fixture
def class_of(client, db, toeic):
    users = _simulate(db, "doanmo", "bohoc", "chamchac", "vung")
    for key in ("doanmo", "chamchac", "vung"):
        _analyze(db, users[key], toeic)
    return users


def test_attention_list_for_teacher(client, db, toeic, class_of, teacher):
    url = f"/courses/{toeic.id}/insights/behavior/attention"
    rows = client.get(url, headers=teacher).json()
    by_id = {r["user_id"]: r for r in rows}
    ids = {k: u.id for k, u in class_of.items()}
    assert ids["vung"] not in by_id  # học tốt thì không cần chú ý
    assert by_id[ids["bohoc"]]["kinds"] == ["inactive"]
    assert by_id[ids["bohoc"]]["inactivity_alert"]["days_inactive"] == 9
    assert by_id[ids["bohoc"]]["generated_at"] is None
    assert "guessing" in by_id[ids["doanmo"]]["kinds"]
    ranks = [service.SEVERITY_RANK[r["top_severity"]] for r in rows]
    assert ranks == sorted(ranks)
    assert "@" not in json.dumps(rows)  # không trả email

    def got(**params):
        return {r["user_id"] for r in client.get(url, params=params, headers=teacher).json()}

    assert got(kind="inactive") == {ids["bohoc"]}
    assert got(kind="slow_pace") == {ids["chamchac"]}
    assert ids["doanmo"] in got(severity="high") and ids["chamchac"] not in got(severity="high")
    assert got(kind="slow_pace", severity="high") == set()
    assert client.get(url, params={"kind": "other"}, headers=teacher).status_code == 422


def test_attention_list_is_for_teachers_only(client, db, toeic, class_of):
    url = f"/courses/{toeic.id}/insights/behavior/attention"
    assert client.get(url, headers=_login(client, class_of["vung"].email)).status_code == 403
    assert client.get(url).status_code == 401
    teacher = _login(client, "giangvien@example.com", "giangvien123")
    assert (
        client.get("/courses/999/insights/behavior/attention", headers=teacher).status_code == 404
    )


def test_attention_list_skips_people_who_left_and_uses_latest_run(client, db, toeic, class_of):
    doanmo, bohoc = class_of["doanmo"], class_of["bohoc"]
    newer = AiRun(
        user_id=doanmo.id,
        course_id=toeic.id,
        task="behavior",
        trigger="session_end",
        status="ok",
        output={"result": {"insights": [], "summary": "Đã ổn."}},
    )
    db.add(newer)
    db.scalar(select(Enrollment).where(Enrollment.user_id == bohoc.id)).status = "dropped"
    db.commit()
    got = {r.user_id for r in service.attention_learners(db, toeic.id)}
    assert got == {class_of["chamchac"].id}


def test_attention_list_does_not_query_per_learner(db, toeic, class_of):
    def count():
        n = []

        def on_query(*_args):
            n.append(1)

        event.listen(engine, "before_cursor_execute", on_query)
        try:
            service.attention_learners(db, toeic.id)
        finally:
            event.remove(engine, "before_cursor_execute", on_query)
        return len(n)

    few = count()
    for i in range(15):
        u = User(email=f"them{i}@example.com", password_hash="x", full_name=f"Thêm {i}")
        db.add(u)
        db.flush()
        db.add(Enrollment(user_id=u.id, course_id=toeic.id, role="learner", status="active"))
    db.commit()
    assert count() == few


def test_empty_course_has_no_attention(db):
    course = Course(code="rong", title="Rỗng", status="published")
    db.add(course)
    db.commit()
    assert service.attention_learners(db, course.id) == []


def test_personas_can_be_combined(db, toeic):
    """Nghỉ lâu và có nhận định: cảnh báo đứng đầu, mức cao nhất tính trên cả hai."""
    persona = replace(BY_KEY["doanmo"], days=(20, 8))
    user = simulate_learners.simulate(db, "toeic", personas=(persona,))["doanmo"]
    db.query(AiRun).delete()
    db.commit()
    _analyze(db, user, toeic)
    (row,) = service.attention_learners(db, toeic.id, kind="inactive")
    assert row.kinds[0] == "inactive" and "guessing" in row.kinds
    assert row.top_severity == "high"


def test_attention_shows_alert_when_ai_found_nothing_wrong(client, db, toeic, teacher):
    """Trước học tốt (AI không nêu vấn đề gì), sau đó nghỉ lâu: không được hiện lời khen cũ."""
    persona = replace(BY_KEY["vung"], days=(20, 10))
    user = simulate_learners.simulate(db, "toeic", personas=(persona,))["vung"]
    run = _analyze(db, user, toeic)
    assert run.output["result"]["insights"] == []
    url = f"/courses/{toeic.id}/insights/behavior/attention"
    (row,) = client.get(url, headers=teacher).json()
    assert row["kinds"] == ["inactive"]
    assert row["summary"] == row["inactivity_alert"]["message"]
    assert row["generated_at"] is None  # không có nhận định nào của AI trong dòng này


def test_agreeing_does_not_make_the_result_outdated(client, db, toeic, learner, auth):
    """AI chỉ đọc phản hồi "chưa đúng"; bấm "đúng với mình" thì không có gì mới để đọc."""
    _analyze(db, learner, toeic)
    insights = _get(client, toeic, auth)["insights"]
    url = f"/insights/behavior/{insights[0]['id']}/feedback"

    def send(**body):
        client.patch(url, json=body, headers=auth)
        return client.post(f"/insights/behavior/refresh?course_id={toeic.id}", headers=auth).json()[
            "reason"
        ]

    assert send(feedback="agree") == "up_to_date"
    assert send(feedback="disagree", reason_code="unclear") == "queued"
    db.query(AiRun).filter(AiRun.status == "queued").delete()
    db.commit()
    # Rút lại "chưa đúng": trở về đúng dữ liệu của lần phân tích
    assert send(feedback="agree") == "up_to_date"
