"""Chạy một lần gọi AI: dựng đầu vào, gọi model, hậu kiểm, cho sửa tối đa AI_MAX_FIXES lần, lưu.

Mỗi lần gọi là một dòng ai_runs (đầu vào, đầu ra, model, khuôn, thời gian, số lần sửa, lỗi).
Trạng thái kết thúc:
- ok: đạt ngay lần đầu; fixed: đạt sau khi sửa;
- failed: vẫn sai sau khi sửa hoặc không gọi được model. Khi đó không lưu gì mới, màn hình tiếp
  tục hiện kết quả lần trước.
"""

import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.ai import AiRun
from app.modules.ai import behavior, mastery
from app.modules.ai.client import AiError, ChatClient, get_client

RAW_KEEP = 2000  # giữ tối đa chừng này ký tự câu trả lời sai để xem lại


@dataclass(frozen=True)
class Task:
    prompt_version: str
    schema: dict
    build_input: Callable[[Session, AiRun, datetime | None], dict | None]
    messages: Callable[[dict], list[dict]]
    fix_message: Callable[[list[str]], str]
    check: Callable[[str, dict], tuple[dict | None, list[str]]]
    save: Callable[[Session, AiRun, dict], None]
    fake_reply: Callable[[list[dict]], str]


TASKS: dict[str, Task] = {
    "behavior": Task(
        prompt_version=behavior.PROMPT_VERSION,
        schema=behavior.SCHEMA,
        build_input=behavior.build_input,
        messages=behavior.messages,
        fix_message=behavior.fix_message,
        check=behavior.check,
        save=behavior.save,
        fake_reply=behavior.fake_reply,
    ),
    "mastery": Task(
        prompt_version=mastery.PROMPT_VERSION,
        schema=mastery.SCHEMA,
        build_input=mastery.build_input,
        messages=mastery.messages,
        fix_message=mastery.fix_message,
        check=mastery.check,
        save=mastery.save,
        fake_reply=mastery.fake_reply,
    ),
}


def execute(
    db: Session, run: AiRun, client: ChatClient | None = None, now: datetime | None = None
) -> AiRun:
    """Chạy lần gọi `run` (đang ở trạng thái running) tới khi xong, rồi commit."""
    task = TASKS[run.task]
    started = time.monotonic()
    run.started_at = run.started_at or now or datetime.now(UTC)
    run.prompt_version = task.prompt_version

    data = task.build_input(db, run, now)
    if data is None:
        # Chưa đủ dữ liệu: không gọi AI, màn hình báo "chưa đủ dữ liệu"
        run.output = {"result": None, "insufficient_data": True}
        run.status = "ok"
    else:
        client = client or get_client(task.fake_reply)
        run.input = data
        run.model = client.model
        _call(db, run, task, client, data)

    run.latency_ms = round((time.monotonic() - started) * 1000)
    run.finished_at = datetime.now(UTC) if now is None else now
    db.commit()
    return run


def _call(db: Session, run: AiRun, task: Task, client: ChatClient, data: dict) -> None:
    base = task.messages(data)
    messages = base
    log: list[dict] = []
    tokens = {"prompt": 0, "output": 0}
    for attempt in range(settings.AI_MAX_FIXES + 1):
        run.retries = attempt
        try:
            reply = client.chat(messages, task.schema)
        except AiError as e:
            log.append({"attempt": attempt, "errors": [str(e)]})
            break
        tokens["prompt"] += reply.prompt_tokens or 0
        tokens["output"] += reply.output_tokens or 0
        result, errors = task.check(reply.content, data)
        if not errors:
            task.save(db, run, result)
            run.status = "ok" if attempt == 0 else "fixed"
            run.output = {"result": result, "tokens": tokens}
            run.errors = log or None
            return
        log.append({"attempt": attempt, "errors": errors, "raw": reply.content[:RAW_KEEP]})
        # Chỉ gửi lại lần trả lời gần nhất kèm lỗi, để câu lệnh không dài dần qua mỗi lần sửa
        messages = [
            *base,
            {"role": "assistant", "content": reply.content},
            {"role": "user", "content": task.fix_message(errors)},
        ]
    run.status = "failed"
    run.output = {"result": None, "tokens": tokens}
    run.errors = log
