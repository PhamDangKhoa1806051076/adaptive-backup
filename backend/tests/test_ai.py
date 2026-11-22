"""Khung gọi AI, việc phân tích hành vi: hậu kiểm, sửa lỗi, hàng đợi, API."""

import json
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import select

from app.models.ai import AiRun, BehaviorInsight
from app.models.content import Course, Skill
from app.models.user import User
from app.modules.ai import behavior
from app.modules.ai.client import FakeClient, OllamaClient
from app.modules.ai.queue import claim_next, enqueue, requeue_interrupted
from app.modules.ai.runner import execute
from app.modules.ai.worker import run_one
from scripts import seed, simulate_learners

TODAY = date(2026, 11, 21)
NOW = datetime(2026, 11, 21, 5, 0, tzinfo=UTC)
DOANMO = next(p for p in simulate_learners.PERSONAS if p.key == "doanmo")


def _login(client, email, password):
    r = client.post("/auth/login", data={"username": email, "password": password})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def toeic(db):
    seed.seed(db)
    return db.scalar(select(Course).where(Course.code == "toeic"))


@pytest.fixture
def learner(db, toeic) -> User:
    """Học viên mẫu hay đoán mò, đủ dữ liệu để phân tích."""
    users = simulate_learners.simulate(db, "toeic", today=TODAY, personas=(DOANMO,))
    db.query(AiRun).delete()  # bỏ các việc AI mà phiên mô phỏng xếp vào
    db.commit()
    return users["doanmo"]


def _run(db, user, course) -> AiRun:
    enqueue(db, user.id, course.id, "behavior", "user_click")
    db.commit()
    return claim_next(db, now=NOW)


def _good_reply(data: dict) -> str:
    """Câu trả lời hợp lệ: đoán mò lên đầu, mỗi loại có tín hiệu một nhận định."""
    rate = data["behavior"]["rapid_guess_rate"]
    kinds = {s["kind"]: s["metric"] for s in data["signals"]}
    assert "guessing" in kinds
    insights = [
        {
            "kind": "guessing",
            "evidence": [{"metric": "behavior.rapid_guess_rate", "value": rate}],
            "severity": "high",
            "summary": f"{round(rate * 100)}% câu trả lời của bạn nhanh hơn 3 giây.",
            "suggestion": "Đọc hết câu trước khi chọn đáp án.",
        }
    ]
    for kind, metric in kinds.items():
        if kind != "guessing":
            value = behavior.flatten(data)[metric]
            insights.append(
                {
                    "kind": kind,
                    "evidence": [{"metric": metric, "value": value}],
                    "severity": "medium",
                    "summary": "Bạn trả lời khá vội.",
                    "suggestion": "Gạch chân từ khóa trước khi chọn.",
                }
            )
    return json.dumps(
        {"insights": insights[:3], "summary": "Bạn học khá đều nhưng hay chọn vội."},
        ensure_ascii=False,
    )


DATA = {
    "behavior": {"rapid_guess_rate": 0.45, "median_answer_sec": 20.4, "time_of_day": {"toi": 75}},
    "activity": {"days_since_last_active": 2, "sessions": {"abandon_rate": 0.06}},
    "lessons": {"pos_noun_01": {"state": "completed", "watched_percent": 97}},
}
DATA["signals"] = behavior.signals(DATA)


def _reply(**insight) -> str:
    base = {
        "kind": "guessing",
        "evidence": [{"metric": "behavior.rapid_guess_rate", "value": 0.45}],
        "severity": "high",
        "summary": "45% câu trả lời quá nhanh.",
        "suggestion": "Đọc kỹ đề, làm 2 phiên ngắn mỗi ngày trong 15 phút.",
    }
    return json.dumps({"insights": [base | insight], "summary": "Bạn học vào buổi tối."})


def test_check_accepts_output_grounded_in_profile():
    result, errors = behavior.check(_reply(), DATA)
    assert errors == []
    assert result["insights"][0]["kind"] == "guessing"


@pytest.mark.parametrize(
    ("insight", "expected"),
    [
        ({"evidence": [{"metric": "behavior.focus_rate", "value": 1}]}, "không có trong hồ sơ"),
        (
            {"evidence": [{"metric": "behavior.rapid_guess_rate", "value": 0.6}]},
            "trong hồ sơ là 0.45",
        ),
        ({"summary": "Bạn đoán mò 62% số câu."}, "con số 62"),
        ({"kind": "distracted"}, "không có tín hiệu cho loại 'distracted'"),
        (
            {"evidence": [{"metric": "behavior.median_answer_sec", "value": 20.4}]},
            "phải gồm một trong các chỉ số 'behavior.rapid_guess_rate'",
        ),
        ({"kind": "lazy"}, "không có trong danh sách"),
        ({"evidence": []}, "Sai mẫu JSON"),
    ],
)
def test_check_rejects_unfounded_output(insight, expected):
    result, errors = behavior.check(_reply(**insight), DATA)
    assert result is None
    assert any(expected in e for e in errors), errors


def test_check_accepts_percent_forms_of_rates():
    reply = json.loads(_reply(summary="Bạn trả lời quá nhanh 45% số câu, chỉ 55% là đọc kỹ."))
    reply["insights"][0]["evidence"][0]["value"] = 45  # tỉ lệ ghi dạng phần trăm
    result, errors = behavior.check(json.dumps(reply), DATA)
    assert errors == []
    assert result["insights"][0]["evidence"][0]["value"] == 0.45


@pytest.mark.parametrize(
    ("insight", "expected"),
    [
        ({"summary": "Bạn đoán mò nhiều 🌟"}, "emoji"),
        ({"summary": "Bạn đoán mò nhiều. Suggestion: đọc kỹ đề."}, "nhãn"),
    ],
)
def test_check_rejects_messy_text(insight, expected):
    errors = behavior.check(_reply(**insight), DATA)[1]
    assert any(expected in e for e in errors), errors


@pytest.mark.parametrize(
    ("summary", "expected"),
    [
        ("Bạn học chủ yếu vào buổi sáng.", "không có câu nào làm vào buổi sáng"),
        ("Bạn hay học khuya.", "buổi khuya"),
    ],
)
def test_check_keeps_overall_summary_descriptive_and_true(summary, expected):
    raw = json.dumps({"insights": json.loads(_reply())["insights"], "summary": summary})
    errors = behavior.check(raw, DATA)[1]
    assert any(expected in e for e in errors), errors


def test_check_strips_advice_from_overall_summary():
    raw = json.dumps(
        {
            "insights": json.loads(_reply(summary="45% câu quá nhanh. Hãy đọc kỹ đề."))["insights"],
            "summary": "Bạn học đều vào buổi tối. Tuy nhiên, bạn nên đọc kỹ đề! Hãy cố gắng nhé.",
        }
    )
    result, errors = behavior.check(raw, DATA)
    assert errors == []
    assert result["summary"] == "Bạn học đều vào buổi tối."
    assert result["insights"][0]["summary"] == "45% câu quá nhanh."
    # Toàn câu khuyên thì giữ nguyên, không để trống
    assert behavior.strip_advice("Hãy học đều.") == "Hãy học đều."


def test_summary_without_signals_drops_unfounded_concerns():
    data = {k: v for k, v in DATA.items() if k != "signals"} | {"signals": []}
    raw = json.dumps(
        {
            "insights": [],
            "summary": "Bạn vững vững kỹ năng Danh từ. Tuy nhiên, bạn chỉ học 5 ngày trong tuần.",
        }
    )
    result, errors = behavior.check(raw, data)
    assert errors == []
    assert result["summary"] == "Bạn vững kỹ năng Danh từ."
    # Câu nào cũng chê thì thay bằng câu trung tính; có tín hiệu thì giữ câu nêu vấn đề
    assert behavior.tidy_summary("Nhưng bạn học ít.", False) == behavior.NO_ISSUE_SUMMARY
    assert behavior.tidy_summary("Nhưng bạn học ít.", True) == "Nhưng bạn học ít."
    assert behavior.drop_repeats("Bạn tiến bộ dần dần.") == "Bạn tiến bộ dần dần."


def test_check_allows_descriptive_summary():
    raw = json.dumps(
        {
            "insights": json.loads(_reply())["insights"],
            "summary": "Bạn học vào buổi tối và trở nên nhanh hơn, nhưng 45% câu trả lời quá vội.",
        }
    )
    assert behavior.check(raw, DATA)[1] == []


def test_strengths_list_good_habits_with_numbers():
    data = {
        "activity": {"active_days_7d": 5, "sessions": {"abandon_rate": 0.1}},
        "behavior": {"rapid_guess_rate": 0.2, "focus_lost_per_session": 0.05},
        "skills": {
            "pos_noun": {"name": "Danh từ", "sample": "ok", "correct_rate": 0.84},
            "pos_adverb": {"name": "Trạng từ", "sample": "low", "correct_rate": 1.0},
        },
    }
    notes = [x["note"] for x in behavior.strengths(data)]
    assert notes == [
        "học đều trong tuần",
        "làm hết gần như mọi phiên",
        "ít rời tab khi làm bài",
        "vững kỹ năng Danh từ",
    ]


def test_check_rejects_broken_json_and_repeated_kind():
    assert behavior.check("không phải JSON", DATA)[1]
    one = json.loads(_reply())["insights"][0]
    raw = json.dumps({"insights": [one, one], "summary": "x"})
    assert any("đã dùng" in e for e in behavior.check(raw, DATA)[1])


def test_signals_flag_metrics_beyond_reference():
    data = {
        "behavior": {"rapid_guess_rate": 0.02, "median_answer_sec": 72.2, "hint_rate": 0.36},
        "activity": {"days_since_last_active": 9, "active_days_7d": 0},
        "lessons": {
            "a": {"state": "opened", "watched_percent": 56},
            "b": {"state": "not_started", "watched_percent": None},
        },
    }
    got = {(s["kind"], s["metric"]) for s in behavior.signals(data)}
    # Nghỉ 9 ngày là inactive, không tính thêm "ít ngày học" là thất thường
    assert got == {
        ("slow_pace", "behavior.median_answer_sec"),
        ("slow_pace", "behavior.hint_rate"),
        ("inactive", "activity.days_since_last_active"),
        ("skipping_video", "lessons.a.watched_percent"),
    }
    assert behavior.signals({"behavior": {}, "activity": {}, "lessons": {}}) == []


def test_check_requires_every_signalled_kind():
    data = dict(DATA, activity={"days_since_last_active": 6, "sessions": {"abandon_rate": 0.5}})
    data["signals"] = behavior.signals(data)
    assert {s["kind"] for s in data["signals"]} == {"guessing", "abandoning", "inactive"}
    errors = behavior.check(_reply(), data)[1]
    assert any("Còn thiếu" in e and "abandoning, inactive" in e for e in errors), errors
    # Không có tín hiệu thì không được nêu vấn đề
    calm = {"behavior": {"rapid_guess_rate": 0.02}, "activity": {}, "lessons": {}, "signals": []}
    assert any("insights phải rỗng" in e for e in behavior.check(_reply(), calm)[1])


def test_flatten_paths():
    assert behavior.flatten({"a": {"b": 1}, "c": [{"d": 2}]}) == {"a.b": 1, "c.0.d": 2}


def test_execute_saves_checked_insights(db, toeic, learner):
    run = _run(db, learner, toeic)
    data = behavior.build_input(db, run, NOW)
    fake = FakeClient(replies=[_good_reply(data)])
    execute(db, run, client=fake, now=NOW)

    assert (run.status, run.retries, run.model, run.prompt_version) == (
        "ok",
        0,
        "fake",
        behavior.PROMPT_VERSION,
    )
    assert run.input["behavior"]["rapid_guess_rate"] == data["behavior"]["rapid_guess_rate"]
    assert "HỒ SƠ HÀNH VI" in fake.calls[0][1]["content"]
    row = db.scalar(select(BehaviorInsight).where(BehaviorInsight.run_id == run.id))
    assert row.kind == "guessing" and row.evidence == {
        "behavior.rapid_guess_rate": data["behavior"]["rapid_guess_rate"]
    }


def test_execute_lets_ai_fix_mistakes(db, toeic, learner):
    run = _run(db, learner, toeic)
    data = behavior.build_input(db, run, NOW)
    wrong = json.loads(_good_reply(data))
    wrong["insights"][0]["evidence"][0]["value"] = 0.99
    fake = FakeClient(replies=[json.dumps(wrong), _good_reply(data)])
    execute(db, run, client=fake, now=NOW)

    assert (run.status, run.retries) == ("fixed", 1)
    assert "không phải 0.99" in run.errors[0]["errors"][0]
    # Lần sửa gửi lại câu trả lời sai và danh sách lỗi
    assert [m["role"] for m in fake.calls[1]] == ["system", "user", "assistant", "user"]
    assert "chưa đạt" in fake.calls[1][-1]["content"]


def test_failed_run_keeps_previous_result(client, db, toeic, learner):
    first = _run(db, learner, toeic)
    data = behavior.build_input(db, first, NOW)
    execute(db, first, client=FakeClient(replies=[_good_reply(data)]), now=NOW)

    second = _run(db, learner, toeic)
    fake = FakeClient(replies=["{}"] * 3)
    execute(db, second, client=fake, now=NOW)
    assert (second.status, second.retries, len(second.errors)) == ("failed", 2, 3)
    # Mỗi lần sửa chỉ kèm lần trả lời gần nhất, câu lệnh không dài dần
    assert [len(c) for c in fake.calls] == [2, 4, 4]
    assert db.scalar(select(BehaviorInsight).where(BehaviorInsight.run_id == second.id)) is None

    auth = _login(client, learner.email, simulate_learners.PASSWORD)
    r = client.get(f"/insights/behavior?course_id={toeic.id}", headers=auth).json()
    assert r["state"] == "ready" and r["last_failed"] is True
    assert r["insights"][0]["kind"] == "guessing"
    assert r["summary"] == "Bạn học khá đều nhưng hay chọn vội."


def test_too_little_data_skips_ai(client, db, toeic):
    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    run = _run(db, user, toeic)
    fake = FakeClient()
    execute(db, run, client=fake, now=NOW)
    assert run.status == "ok" and run.output["insufficient_data"] is True
    assert fake.calls == []
    auth = _login(client, "hocvien@example.com", "hocvien123")
    r = client.get(f"/insights/behavior?course_id={toeic.id}", headers=auth).json()
    assert r["state"] == "insufficient_data"


def test_ollama_unreachable_marks_failed(db, toeic, learner):
    run = _run(db, learner, toeic)
    execute(db, run, client=OllamaClient(url="http://127.0.0.1:9"), now=NOW)
    assert run.status == "failed"
    assert "Không gọi được Ollama" in run.errors[0]["errors"][0]


def test_worker_survives_unexpected_error(db, toeic, learner, monkeypatch):
    enqueue(db, learner.id, toeic.id, "behavior", "user_click")
    db.commit()

    def boom(*_args, **_kwargs):
        raise RuntimeError("hỏng")

    monkeypatch.setattr(behavior, "build_profile", boom)
    run = run_one(db)
    db.expire_all()
    run = db.get(AiRun, run.id)
    assert run.status == "failed" and "RuntimeError" in run.errors[0]["errors"][0]
    assert run_one(db) is None  # hết việc


def test_fake_provider_runs_through_worker(db, toeic, learner):
    """AI_PROVIDER=fake (đặt trong conftest): luồng nền chạy được không cần Ollama."""
    enqueue(db, learner.id, toeic.id, "behavior", "user_click")
    db.commit()
    run = run_one(db)
    assert run.status == "ok" and run.model == "fake"
    # AI giả nêu thẳng các tín hiệu (hay đoán mò: đoán mò và làm vội)
    kinds = [i["kind"] for i in run.output["result"]["insights"]]
    assert kinds == [s["kind"] for s in run.input["signals"]][: len(kinds)]
    assert "guessing" in kinds


def test_finishing_sessions_queues_one_analysis(client, db, toeic):
    auth = _login(client, "hocvien@example.com", "hocvien123")
    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    noun = db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))
    body = {"course_id": toeic.id, "mode": "practice", "skill_id": noun.id}
    for _ in range(2):
        s = client.post("/practice/sessions", json=body, headers=auth).json()
        client.post(f"/practice/sessions/{s['id']}/finish", json={}, headers=auth)
    runs = db.scalars(select(AiRun).where(AiRun.user_id == user.id)).all()
    assert [(r.task, r.trigger, r.status) for r in runs] == [
        ("behavior", "session_end", "queued"),
        ("mastery", "session_end", "queued"),
    ]


def test_refresh_and_teacher_view(client, db, toeic, learner):
    auth = _login(client, learner.email, simulate_learners.PASSWORD)
    url = f"/insights/behavior/refresh?course_id={toeic.id}"
    assert client.post(url, headers=auth).json() == {"queued": True}
    assert client.post(url, headers=auth).json() == {"queued": False}
    r = client.get(f"/insights/behavior?course_id={toeic.id}", headers=auth).json()
    assert (r["state"], r["pending"]) == ("none", True)

    teacher = _login(client, "giangvien@example.com", "giangvien123")
    t_url = f"/courses/{toeic.id}/learners/{learner.id}/insights/behavior"
    assert client.get(t_url, headers=teacher).json()["pending"] is True
    assert client.get(t_url, headers=auth).status_code == 403


def test_interrupted_runs_are_requeued(db, toeic, learner):
    _run(db, learner, toeic)
    assert requeue_interrupted(db) == 1
    assert db.scalar(select(AiRun.status)) == "queued"
