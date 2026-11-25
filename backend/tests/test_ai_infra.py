"""Hạ tầng AI: hàng đợi, luồng nền, khung chạy, gọi model. Không phụ thuộc việc AI cụ thể."""

import time
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.models.ai import AiRun
from app.models.content import Course, Skill
from app.models.user import User
from app.modules.ai import queue as ai_queue
from app.modules.ai import runner, worker
from app.modules.ai.client import AiError, FakeClient, OllamaClient, Reply
from app.modules.ai.queue import claim_next, enqueue, requeue_interrupted, worker_lock
from app.modules.ai.runner import Task, execute
from app.modules.practice import service as practice
from app.modules.practice.schemas import AnswerIn, StartSessionIn
from app.modules.profile.builder import build_profile
from scripts import seed
from tests.conftest import TestSession, engine

T0 = datetime(2026, 11, 20, 8, 0, tzinfo=UTC)


@pytest.fixture
def toeic(db):
    seed.seed(db)
    return db.scalar(select(Course).where(Course.code == "toeic"))


@pytest.fixture
def me(db, toeic) -> User:
    return db.scalar(select(User).where(User.email == "hocvien@example.com"))


@pytest.fixture
def toy(monkeypatch):
    """Việc AI tối giản, để thử khung chạy mà không dính tới nội dung phân tích."""
    saved = []
    monkeypatch.setitem(
        runner.TASKS,
        "behavior",
        Task(
            prompt_version="toy",
            schema={},
            build_input=lambda db, run, now: {"x": 1},
            messages=lambda data: [{"role": "user", "content": "x"}],
            fix_message=lambda errors: "; ".join(errors),
            check=lambda raw, data: ({"v": raw}, []) if raw == "tốt" else (None, ["chưa tốt"]),
            save=lambda db, run, result: saved.append((run.id, result)),
            fake_reply=lambda messages: "tốt",
        ),
    )
    return saved


def _queue(db, me, course, task="behavior"):
    run = enqueue(db, me.id, course.id, task, "user_click")
    db.commit()
    return run


def _statuses(db):
    db.expire_all()
    return db.scalars(select(AiRun.status).order_by(AiRun.id)).all()


def _start(db, me, toeic, now=T0):
    noun = db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))
    body = StartSessionIn(course_id=toeic.id, mode="practice", skill_id=noun.id)
    return practice.start_session(db, me, body, now=now)


# --- Hàng đợi ----------------------------------------------------------------------------------


def test_new_work_waits_behind_running_one(db, toeic, me):
    assert _queue(db, me, toeic) is not None
    assert _queue(db, me, toeic) is None  # gộp vào việc đang chờ
    running = claim_next(db)
    waiting = _queue(db, me, toeic)  # nộp bài trong lúc AI đang chạy: không bị bỏ
    assert waiting is not None and waiting.id != running.id
    assert _queue(db, me, toeic) is None
    assert _statuses(db) == ["running", "queued"]


def test_same_kind_never_runs_in_parallel_but_others_do(db, toeic, me):
    _queue(db, me, toeic)
    claim_next(db)
    _queue(db, me, toeic)
    assert claim_next(db) is None
    _queue(db, me, toeic, task="mastery")
    other = claim_next(db)
    assert other.task == "mastery"


def test_other_integrity_errors_are_not_hidden(db, toeic, me):
    with pytest.raises(IntegrityError):
        enqueue(db, me.id, toeic.id, "khong_co", "user_click")
    db.rollback()
    with pytest.raises(IntegrityError):
        enqueue(db, 999_999, toeic.id, "behavior", "user_click")
    db.rollback()


def test_interrupted_run_is_requeued_or_replaced(db, toeic, me):
    _queue(db, me, toeic)
    claim_next(db)
    assert requeue_interrupted(db) == 1
    assert _statuses(db) == ["queued"]
    claim_next(db)
    _queue(db, me, toeic)
    assert requeue_interrupted(db) == 0  # đã có việc chờ: không tạo hai việc chờ cùng loại
    assert _statuses(db) == ["failed", "queued"]


def test_only_one_process_holds_the_worker_lock(db):
    with worker_lock(engine) as first:
        assert first is not None
        first.check()
        with worker_lock(engine) as second:
            assert second is None
    with worker_lock(engine) as again:
        assert again is not None


# --- Luồng nền ---------------------------------------------------------------------------------


@pytest.fixture
def background(monkeypatch):
    monkeypatch.setattr(worker, "engine", engine)
    monkeypatch.setattr(worker, "SessionLocal", TestSession)
    monkeypatch.setattr(worker, "POLL_SEC", 0.02)
    monkeypatch.setattr(worker, "LOCK_RETRY_SEC", 0.05)
    w = worker.Worker()
    yield w
    w.stop()


def _wait_status(db, status, timeout=5.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if set(_statuses(db)) == {status}:
            return True
        db.rollback()
        time.sleep(0.03)
    return False


def test_worker_runs_again_after_stop_and_start(db, toeic, me, toy, background):
    background.start()
    _queue(db, me, toeic)
    assert _wait_status(db, "ok")
    background.stop()
    background.start()
    _queue(db, me, toeic)
    assert _wait_status(db, "ok") and len(toy) == 2


def test_second_worker_does_not_steal_running_work(db, toeic, me, toy, background):
    with worker_lock(engine) as lock:
        assert lock is not None
        _queue(db, me, toeic)
        claim_next(db)
        background.start()
        time.sleep(0.3)
        assert _statuses(db) == ["running"]  # không bị xếp lại
        db.rollback()
    assert _wait_status(db, "ok")  # nơi kia tắt thì nhận lại việc dở


def test_worker_records_unexpected_error(db, toeic, me, toy, monkeypatch):
    monkeypatch.setattr(worker, "execute", lambda *a, **k: 1 / 0)
    _queue(db, me, toeic)
    run = worker.run_one(db)
    assert run.status == "failed" and "ZeroDivisionError" in run.errors[0]["errors"][0]
    assert run.latency_ms is not None


# --- Khung chạy --------------------------------------------------------------------------------


def test_no_transaction_is_held_while_waiting_for_model(db, toeic, me, toy):
    _queue(db, me, toeic)
    run = claim_next(db)
    seen = []

    class Client(FakeClient):
        def chat(self, messages, schema):
            seen.append(db.in_transaction())
            return Reply("tốt")

    execute(db, run, client=Client())
    assert seen == [False]
    assert run.status == "ok" and run.input == {"x": 1}


def test_result_is_dropped_when_run_was_deleted_or_requeued(db, toeic, me, toy):
    def client(action):
        class Client(FakeClient):
            def chat(self, messages, schema):
                with TestSession() as other:
                    action(other)
                return Reply("tốt")

        return Client()

    _queue(db, me, toeic)
    run = claim_next(db)
    assert execute(db, run, client=client(requeue_interrupted)) is None
    assert _statuses(db) == ["queued"]

    run = claim_next(db)

    def wipe(other):
        other.query(AiRun).delete()
        other.commit()

    assert execute(db, run, client=client(wipe)) is None
    assert toy == []


def test_truncated_reply_is_sent_back_for_fixing(db, toeic, me, toy, monkeypatch):
    monkeypatch.setattr(runner.settings, "AI_NUM_CTX", 1000)

    class Client(FakeClient):
        def chat(self, messages, schema):
            self.calls.append(messages)
            first = len(self.calls) == 1
            return Reply("tốt", prompt_tokens=950, output_tokens=10, truncated=first)

    client = Client()
    _queue(db, me, toeic)
    run = execute(db, claim_next(db), client=client)
    assert (run.status, run.retries, run.output["truncated"]) == ("fixed", 1, 1)
    assert "bị cắt" in run.errors[0]["errors"][0] and "bị cắt" in client.calls[1][-1]["content"]
    assert run.output["context_warning"] == 950
    assert run.output["tokens"] == {"prompt": 1900, "output": 20}


# --- Gọi model ---------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, text="không phải JSON"),
        httpx.Response(200, json={"khac": 1}),
        httpx.Response(200, json=["danh sách"]),
        httpx.Response(200, json={"message": {"content": None}}),
        httpx.Response(500, text="hỏng"),
    ],
)
def test_broken_model_response_is_a_clear_error(monkeypatch, response):
    monkeypatch.setattr(httpx, "post", lambda *a, **k: response)
    with pytest.raises(AiError):
        OllamaClient().chat([], {})


def test_model_call_limits_output_and_reports_truncation(monkeypatch):
    sent = {}

    def post(url, json, timeout):
        sent.update(json["options"])
        return httpx.Response(
            200,
            json={
                "message": {"content": "{"},
                "done_reason": "length",
                "prompt_eval_count": 7,
                "eval_count": 9,
            },
        )

    monkeypatch.setattr(httpx, "post", post)
    reply = OllamaClient().chat([], {})
    assert reply.truncated and (reply.prompt_tokens, reply.output_tokens) == (7, 9)
    assert sent["num_predict"] == 1200 and sent["num_ctx"] == 8192


# --- Nối với phiên làm bài ---------------------------------------------------------------------


def _triggers(db):
    db.expire_all()
    return db.scalars(select(AiRun.trigger).order_by(AiRun.id)).all()


def test_every_way_a_session_ends_queues_analysis(db, toeic, me):
    s = _start(db, me, toeic)
    practice.finish(db, me, s.id, "abandoned", now=T0)  # bỏ dở khi chưa làm câu nào cũng là dữ liệu
    assert _triggers(db) == ["session_end"]

    def clear():
        db.query(AiRun).delete()
        db.commit()

    clear()
    _start(db, me, toeic)
    _start(db, me, toeic)  # mở phiên mới: phiên cũ bị bỏ dở
    assert _triggers(db) == ["session_closed"]

    clear()
    assert practice.current_session(db, me, toeic.id, now=T0 + timedelta(hours=5)) is None
    assert _triggers(db) == ["session_closed"]

    clear()
    s = _start(db, me, toeic, now=T0 + timedelta(hours=6))
    with pytest.raises(Exception, match="hết hạn"):
        practice.finish(db, me, s.id, "submitted", now=T0 + timedelta(hours=12))
    assert _triggers(db) == ["session_closed"]


def test_building_profile_does_not_queue_work(db, toeic, me):
    _start(db, me, toeic)
    p = build_profile(db, me.id, toeic.id, now=T0 + timedelta(hours=5))
    assert p["activity"]["sessions"]["timeout"] == 1
    assert db.scalar(select(func.count()).select_from(AiRun)) == 0


def test_queue_failure_does_not_break_submitting(db, toeic, me, monkeypatch):
    s = _start(db, me, toeic)
    q = s.questions[0]
    practice.answer(
        db,
        me,
        s.id,
        AnswerIn(question_id=q.id, selected_option_id=q.options[0].id, time_spent_ms=9000),
        now=T0 + timedelta(minutes=1),
    )

    def broken(*args, **kwargs):
        raise RuntimeError("hàng đợi hỏng")

    monkeypatch.setattr(ai_queue, "enqueue", broken)
    out = practice.finish(db, me, s.id, "submitted", now=T0 + timedelta(minutes=2))
    assert (out.answered, out.end_reason) == (1, "submitted")
    db.expire_all()
    assert practice.get_session(db, me, s.id).end_reason == "submitted"


def test_work_is_queued_only_after_answers_are_committed(db, toeic, me, monkeypatch):
    s = _start(db, me, toeic)
    visible = []
    real = ai_queue.enqueue

    def spy(session, *args):
        with TestSession() as other:
            visible.append(practice.get_session(other, me, s.id).end_reason)
        return real(session, *args)

    monkeypatch.setattr(ai_queue, "enqueue", spy)
    practice.finish(db, me, s.id, "submitted", now=T0 + timedelta(minutes=1))
    assert visible == ["submitted", "submitted"]
