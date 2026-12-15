"""Chạy một lần gọi AI: dựng đầu vào, gọi model, hậu kiểm, cho sửa tối đa AI_MAX_FIXES lần, lưu.

Mỗi lần gọi là một dòng ai_runs (đầu vào, đầu ra, model, khuôn, thời gian, số lần sửa, lỗi).
Trạng thái kết thúc:
- ok: đạt ngay lần đầu; fixed: đạt sau khi sửa;
- failed: vẫn sai sau khi sửa hoặc không gọi được model. Khi đó không lưu gì mới, màn hình tiếp
  tục hiện kết quả lần trước.
- fallback: AI sai hoặc lỗi nhưng việc có phương án do code lập (lộ trình): lưu kết quả của code.
"""

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.ai import AiRun
from app.modules.ai import behavior, mastery, plan
from app.modules.ai.client import AiError, ChatClient, get_client, model_for

log = logging.getLogger(__name__)
CTX_WARN = 0.9  # câu lệnh chiếm chừng này ngữ cảnh thì ghi cảnh báo
RAW_KEEP = 2000  # giữ tối đa chừng này ký tự câu trả lời sai để xem lại


@dataclass(frozen=True)
class Task:
    prompt_version: str
    # Khuôn đầu ra; hàm thì dựng theo dữ liệu (chỉ cho chọn loại, chỉ số có thật)
    schema: dict | Callable[[dict], dict]
    build_input: Callable[[Session, AiRun, datetime | None], dict | None]
    messages: Callable[[dict], list[dict]]
    fix_message: Callable[[list[str]], str]
    check: Callable[[str, dict], tuple[dict | None, list[str]]]
    save: Callable[[Session, AiRun, dict], None]
    fake_reply: Callable[[list[dict]], str]
    # Kết quả do code lập khi AI lỗi (status "fallback"); None: giữ kết quả lần trước
    fallback: Callable[[dict], dict] | None = None


TASKS: dict[str, Task] = {
    "behavior": Task(
        prompt_version=behavior.PROMPT_VERSION,
        schema=behavior.schema,
        build_input=behavior.build_input,
        messages=behavior.messages,
        fix_message=behavior.fix_message,
        check=behavior.check,
        save=behavior.save,
        fake_reply=behavior.fake_reply,
    ),
    "mastery": Task(
        prompt_version=mastery.PROMPT_VERSION,
        schema=mastery.schema,
        build_input=mastery.build_input,
        messages=mastery.messages,
        fix_message=mastery.fix_message,
        check=mastery.check,
        save=mastery.save,
        fake_reply=mastery.fake_reply,
    ),
    "plan": Task(
        prompt_version=plan.PROMPT_VERSION,
        schema=plan.schema,
        build_input=plan.build_input,
        messages=plan.messages,
        fix_message=plan.fix_message,
        check=plan.check,
        save=plan.save,
        fake_reply=plan.fake_reply,
        fallback=plan.fallback,
    ),
}


@dataclass
class Outcome:
    """Kết quả các lần gọi model, chỉ gồm dữ liệu thường (không dính tới database)."""

    result: dict | None = None
    retries: int = 0
    errors: list[dict] = field(default_factory=list)
    prompt_tokens: int = 0
    output_tokens: int = 0
    max_prompt_tokens: int = 0
    truncated: int = 0
    host: str | None = None  # máy Ollama đã trả lời

    def output(self) -> dict:
        out: dict = {
            "result": self.result,
            "tokens": {"prompt": self.prompt_tokens, "output": self.output_tokens},
        }
        if self.max_prompt_tokens >= CTX_WARN * settings.AI_NUM_CTX:
            out["context_warning"] = self.max_prompt_tokens
        if self.truncated:
            out["truncated"] = self.truncated
        if self.host:
            out["host"] = self.host
        return out


def execute(
    db: Session, run: AiRun, client: ChatClient | None = None, now: datetime | None = None
) -> AiRun | None:
    """Chạy lần gọi `run` (đang ở trạng thái running) tới khi xong, rồi commit.

    Không giữ transaction trong lúc chờ model. None nếu trong lúc đó việc đã bị xóa hoặc xếp lại:
    kết quả của lượt này bị bỏ.
    """
    task = TASKS[run.task]
    started = time.monotonic()
    run_id = run.id
    run.started_at = started_at = run.started_at or now or datetime.now(UTC)
    run.prompt_version = task.prompt_version

    data = task.build_input(db, run, now)
    outcome: Outcome | None = None
    if data is not None:
        client = client or get_client(task.fake_reply, model_for(run.task))
        run.input = data
        run.model = client.model
        db.commit()
        outcome = _call(task, client, data)
        outcome.host = getattr(client, "host", None)
    else:
        db.commit()

    row = db.scalar(
        select(AiRun)
        .where(AiRun.id == run_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None or row.status != "running" or row.started_at != started_at:
        db.rollback()
        log.warning("AI run %s đã bị xóa hoặc xếp lại, bỏ kết quả", run_id)
        return None
    if outcome is None:
        # Chưa đủ dữ liệu: không gọi AI, màn hình báo "chưa đủ dữ liệu"
        row.output = {"result": None, "insufficient_data": True}
        row.status = "ok"
    else:
        fell_back = outcome.result is None and task.fallback is not None
        if fell_back:
            outcome.result = task.fallback(data)
        row.retries = outcome.retries
        row.output = outcome.output()
        row.errors = outcome.errors or None
        if outcome.result is None:
            row.status = "failed"
        elif fell_back:
            row.status = "fallback"
            task.save(db, row, outcome.result)
        else:
            row.status = "ok" if outcome.retries == 0 else "fixed"
            task.save(db, row, outcome.result)
    row.latency_ms = round((time.monotonic() - started) * 1000)
    row.finished_at = now or datetime.now(UTC)
    db.commit()
    return row


def _call(task: Task, client: ChatClient, data: dict) -> Outcome:
    base = task.messages(data)
    messages = base
    schema = task.schema(data) if callable(task.schema) else task.schema
    out = Outcome()
    for attempt in range(settings.AI_MAX_FIXES + 1):
        out.retries = attempt
        try:
            reply = client.chat(messages, schema)
        except AiError as e:
            out.errors.append({"attempt": attempt, "errors": [str(e)]})
            break
        out.prompt_tokens += reply.prompt_tokens or 0
        out.output_tokens += reply.output_tokens or 0
        out.max_prompt_tokens = max(out.max_prompt_tokens, reply.prompt_tokens or 0)
        if reply.truncated:
            out.truncated += 1
            result, errors = None, ["Kết quả bị cắt vì quá dài: viết ngắn gọn hơn"]
        else:
            result, errors = task.check(reply.content, data)
        if not errors:
            out.result = result
            return out
        out.errors.append({"attempt": attempt, "errors": errors, "raw": reply.content[:RAW_KEEP]})
        # Chỉ gửi lại lần trả lời gần nhất kèm lỗi, để câu lệnh không dài dần qua mỗi lần sửa
        messages = [
            *base,
            {"role": "assistant", "content": reply.content},
            {"role": "user", "content": task.fix_message(errors)},
        ]
    return out
