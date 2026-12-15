"""Chatbot tư vấn tuyển sinh công khai (không đăng nhập).

Giống đường chat của gia sư (tìm đoạn trích → ghép prompt → stream → hậu kiểm → ai_runs) nhưng:
- không có người dùng: lịch sử do trình duyệt gửi kèm (tối đa 6 tin), không lưu tutor_messages,
  ai_runs ghi user_id NULL và không ghi IP;
- chỉ tìm trong kho 'admission' (data/admissions/docs);
- mọi con số (điểm xét tuyển, điểm chuẩn, chênh lệch) do code tính sẵn trong "dữ liệu tuyển sinh";
  câu hỏi nêu tổng điểm (vd "24 điểm A01") thì code đối chiếu luôn rồi mới hỏi model;
- chống spam đơn giản: câu hỏi ngắn (ADMISSION_MAX_QUESTION), mỗi IP chỉ một câu đang trả lời.
"""

import json
import logging
import re
import threading
import time
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.ai import AiRun
from app.modules.admissions import calc
from app.modules.admissions.data import Catalog, load_catalog
from app.modules.admissions.schemas import AdmissionChatIn, CheckIn
from app.modules.ai.client import AiError, get_embedder, get_stream_client, model_for
from app.modules.support.triage import Triage, classify
from app.modules.tutor import knowledge, service
from app.modules.tutor.knowledge import Hit

log = logging.getLogger(__name__)

TASK = service.TASK  # dùng chung model với gia sư (AI_TASK_MODELS["tutor"])
TRIGGER = "chat_admission"
PROMPT_VERSION = "admission-v3"
SCOPE = service.Scope(kind="admission", title="Tư vấn tuyển sinh", course_ids=[])
DATA_MARK = "Dữ liệu tuyển sinh mẫu (JSON):\n"
SHORT_FOLLOWUP = 40

# --- Đọc điểm trong câu hỏi --------------------------------------------------------------------

COMBO_RE = re.compile(r"(?<![A-Za-z0-9])([ABDabd]\d{2})(?![A-Za-z0-9])")
SCORE_RE = re.compile(r"(?<![\d.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:điểm|đ)(?!\w)", re.I)


def parse_question(cat: Catalog, text: str) -> tuple[str | None, float | None]:
    """Tổ hợp (A00, A01…) và tổng điểm thang 30 nêu trong câu hỏi, nếu có."""
    combo = next((c.upper() for c in COMBO_RE.findall(text) if c.upper() in cat.combos), None)
    total = next(
        (
            v
            for v in (float(x.replace(",", ".")) for x in SCORE_RE.findall(text))
            if 10 <= v <= cat.max_total
        ),
        None,
    )
    return combo, total


def question_check(cat: Catalog, question: str, page_check: CheckIn | None) -> dict | None:
    """Kết quả đối chiếu đưa cho model: ưu tiên tổng điểm nêu trong câu hỏi, không thì lần đối
    chiếu gần nhất trên trang (tính lại ở server, không tin số trình duyệt gửi)."""
    combo, total = parse_question(cat, question)
    if total is not None:
        return calc.compare_total(cat, combo, total)
    if page_check is not None:
        try:
            return calc.check_scores(
                cat, page_check.combo, page_check.scores, page_check.area, page_check.group
            )
        except ValueError:
            return None
    return None


# --- Dữ liệu và prompt -------------------------------------------------------------------------


def describe_check(cat: Catalog, check: dict) -> dict:
    out: dict = {}
    if check["combo"]:
        out["tổ hợp"] = f"{check['combo']} ({', '.join(check['subjects'])})"
    else:
        out["tổ hợp"] = "không nêu: so với mọi ngành (điểm chuẩn mẫu như nhau giữa các tổ hợp)"
    if check["scores"] is not None:
        out["điểm từng môn"] = dict(zip(check["subjects"], check["scores"], strict=True))
        out["tổng 3 môn"] = check["raw_total"]
        out["điểm ưu tiên (đã tính giảm dần)"] = check["priority"]
    else:
        out["ghi chú"] = "điểm người hỏi tự nêu, coi là điểm xét tuyển đã gồm ưu tiên"
    out["điểm xét tuyển"] = check["total"]
    out["so với điểm chuẩn mẫu"] = f"năm {check['year']}, phương thức {check['method']}"
    out["từng ngành"] = [
        {
            "ngành": f"{p['title']} ({p['code']})",
            "điểm chuẩn mẫu": p["cutoff"],
            "chênh lệch": p["diff"],
            "đánh giá": p["chance_label"],
            "điểm chuẩn mẫu 3 năm": f"{', '.join(f'{v:g}' for v in p['trend']['values'])} "
            f"({p['trend']['direction']})",
        }
        for p in check["programs"]
    ]
    # Gom sẵn theo nhãn để model nhỏ không xếp nhầm ngành "cân nhắc" vào nhóm "khả năng cao"
    out["tóm tắt"] = {
        label: ", ".join(p["title"] for p in check["programs"] if p["chance"] == key) or "không có"
        for key, label in calc.CHANCE_LABELS.items()
    }
    if check["not_accepting"]:
        out["ngành không xét tổ hợp này"] = [
            f"{p['title']} (xét {', '.join(p['combos'])})" for p in check["not_accepting"]
        ]
    out["quy ước đánh giá"] = (
        f"chênh lệch từ +{cat.high_margin:g} trở lên: khả năng cao; từ {cat.low_margin:g} đến dưới "
        f"+{cat.high_margin:g}: cân nhắc; dưới {cat.low_margin:g}: khả năng thấp"
    )
    return out


def admission_data(cat: Catalog, check: dict | None) -> dict:
    """Dữ kiện tuyển sinh mẫu đưa vào prompt (ngắn gọn, không id nội bộ)."""
    labels = {m: v["label"] for m, v in cat.methods.items()}
    data: dict = {
        "lưu ý": "mọi số liệu là số liệu MẪU (giả định), không phải số chính thức của trường",
        "phương thức xét tuyển": {v["label"]: f"thang {v['scale']}" for v in cat.methods.values()},
        "ngành": [
            {
                "ngành": f"{p.title} ({p.code})",
                "giới thiệu": p.summary,
                "nghề nghiệp": list(p.careers),
                "tổ hợp xét tuyển": [f"{c} ({', '.join(cat.combos[c])})" for c in p.combos],
                "chỉ tiêu mẫu": p.quota,
                "điểm chuẩn mẫu": {
                    labels.get(m, m): {str(y): v for y, v in by_year.items()}
                    for m, by_year in p.cutoffs.items()
                },
            }
            for p in cat.programs
        ],
    }
    if check is not None:
        data["kết quả đối chiếu điểm"] = describe_check(cat, check)
    return data


INTRO = """Bạn là tư vấn viên tuyển sinh AI của khoa Công nghệ thông tin. Người hỏi là học sinh \
THPT hoặc phụ huynh đang tìm hiểu ngành học, phương thức xét tuyển, điểm chuẩn, điểm ưu tiên, \
học phí và hỗ trợ tài chính."""

RULES = """Quy tắc:
- Trả lời bằng tiếng Việt, xưng "mình", gọi người hỏi là "bạn", thân thiện, ngắn gọn (thường \
dưới 180 từ), dùng gạch đầu dòng khi liệt kê.
- Chỉ dùng thông tin trong "Tài liệu tham khảo" ở tin nhắn cuối và dữ liệu tuyển sinh mẫu bên \
dưới. Dùng ý từ đoạn nào thì ghi số đoạn ngay sau ý đó, dạng [1]. Không có thông tin thì nói \
chưa có và mời hỏi phòng Tuyển sinh của trường, không đoán.
- Điểm chuẩn, chỉ tiêu, học phí đều là số liệu mẫu (giả định): câu trả lời có con số thì nói rõ \
đó là số liệu mẫu, cần đối chiếu đề án tuyển sinh chính thức.
- Hỏi "có đỗ không": chỉ đọc lại đúng mục "kết quả đối chiếu điểm" (điểm xét tuyển, điểm chuẩn \
mẫu, chênh lệch, đánh giá từng ngành); không tự cộng điểm, không tự tính điểm ưu tiên, không \
nêu điểm nào không có trong dữ liệu. Viết mỗi ngành một dòng: "Tên ngành: điểm chuẩn mẫu X, \
chênh lệch Y → nhãn đánh giá", rồi đọc lại đúng mục "tóm tắt"; không gộp ngành khác nhãn vào \
một nhóm. Không có mục đó thì mời nhập điểm 3 môn ở mục "Đối chiếu điểm" trên trang.
- Không bao giờ hứa chắc đỗ hay chắc trượt: điểm chuẩn thay đổi mỗi năm theo số thí sinh và \
chỉ tiêu. Chỉ dùng đúng nhãn "khả năng cao", "cân nhắc", "khả năng thấp" của từng ngành; không \
viết "sẽ đỗ", "có thể đỗ", "khả năng cao đỗ", "đáp ứng điều kiện trúng tuyển" hay "chắc \
chắn". Ngành "cân nhắc" hoặc "khả năng thấp" thì gợi ý đặt thêm nguyện vọng ngành có điểm \
chuẩn mẫu thấp hơn.
- Hỏi nên chọn ngành nào: dựa vào giới thiệu và nghề nghiệp của từng ngành, mời làm mục \
"Trắc nghiệm sở thích" trên trang.
- Không tự đưa số điện thoại, email, địa chỉ hay trang web không có trong tài liệu.
- Nói tự nhiên: không nhắc "JSON", tên trường dữ liệu hay "đoạn tài liệu số"."""


def system_prompt(data: dict) -> str:
    return f"{INTRO}\n\n{RULES}\n\n{DATA_MARK}{json.dumps(data, ensure_ascii=False)}"


def user_turn(question: str, hits: list[Hit]) -> str:
    if hits:
        docs = "\n\n".join(f"[{i}] {h.locator}\n{h.content}" for i, h in enumerate(hits, start=1))
    else:
        docs = "(không tìm thấy đoạn nào liên quan trong tài liệu tuyển sinh)"
    return f"{service.DOCS_MARK}{docs}{service.QUESTION_MARK}{question}"


def build_messages(data: dict, history: list[dict], hits: list[Hit], question: str) -> list[dict]:
    msgs = [{"role": "system", "content": system_prompt(data)}]
    for m in history[-settings.TUTOR_HISTORY_TURNS :]:
        msgs.append({"role": m["role"], "content": service._clip(m["content"], 700)})
    while len(msgs) > 1 and msgs[1]["role"] == "assistant":
        msgs.pop(1)
    msgs.append({"role": "user", "content": user_turn(question, hits)})
    return msgs


def search_query(cat: Catalog, question: str, history: list[dict]) -> str:
    """Viết tắt tên ngành (CNPM, HTTT…) được thêm tên đầy đủ để khớp tài liệu. Câu hỏi nối tiếp
    ngắn không nêu ngành nào ("còn học phí?") thì tìm kèm câu hỏi trước."""
    query, named = question, False
    low = question.lower()
    for p in cat.programs:
        abbr = p.code.rsplit("-", 1)[-1]
        if re.search(rf"(?<!\w){abbr}(?!\w)", question, re.I):
            query, named = f"{query} {p.title}", True
        elif p.title.lower() in low:
            named = True
    if named or len(question) >= SHORT_FOLLOWUP:
        return query
    prev = next((m["content"] for m in reversed(history) if m["role"] == "user"), None)
    return f"{prev} {question}" if prev else question


# --- AI giả ------------------------------------------------------------------------------------


def fake_reply(messages: list[dict]) -> str:
    """AI giả (AI_PROVIDER=fake): đọc lại kết quả đối chiếu và đoạn trích đầu tiên."""
    last = messages[-1]["content"]
    docs_part, _, question = last.partition(service.QUESTION_MARK)
    docs_part = docs_part.removeprefix(service.DOCS_MARK)
    blocks = re.findall(r"^\[(\d+)\] (.+)\n((?:.+\n?)+)", docs_part, flags=re.M)
    try:
        data = json.loads(messages[0]["content"].split(DATA_MARK, 1)[1])
    except (IndexError, ValueError):
        data = {}
    parts = [f'*(Chế độ AI thử nghiệm)* Về câu hỏi "{service._clip(question.strip(), 80)}":']
    check = data.get("kết quả đối chiếu điểm")
    if check:
        parts.append(
            f"\n\nVới điểm xét tuyển **{check['điểm xét tuyển']:g}**, so với điểm chuẩn mẫu "
            f"({check['so với điểm chuẩn mẫu']}):"
        )
        for row in check["từng ngành"]:
            parts.append(
                f"\n- {row['ngành']}: điểm chuẩn mẫu {row['điểm chuẩn mẫu']:g}, chênh "
                f"{row['chênh lệch']:+g}, **{row['đánh giá']}**"
            )
    if blocks:
        n, label, body = blocks[0]
        parts.append(f"\n\nTheo **{label}**, {service._first_sentences(body, 220)} [{n}]")
    elif not check:
        parts.append("\n\nMình chưa tìm thấy thông tin này trong tài liệu tuyển sinh.")
    parts.append(
        "\n\nĐây là số liệu mẫu, bạn nhớ đối chiếu đề án tuyển sinh chính thức và hỏi phòng "
        "Tuyển sinh của trường nhé."
    )
    return "".join(parts)


# --- Hậu kiểm ----------------------------------------------------------------------------------

SCORE_NUM_RE = re.compile(r"(?<![\d.,])([123]\d[.,]\d{1,2})(?![\d.,]*\d)")
ANY_NUM_RE = re.compile(r"\d+(?:[.,]\d+)?")


def unknown_scores(answer: str, pool_text: str) -> list[str]:
    """Số dạng điểm thang 30 có phần thập phân (vd 24,75) mà dữ liệu, tài liệu và câu hỏi không
    có: dấu hiệu model tự cộng điểm hoặc bịa điểm chuẩn."""
    have = {float(x.replace(",", ".")) for x in ANY_NUM_RE.findall(pool_text)}
    flags = []
    for raw in SCORE_NUM_RE.findall(answer):
        v = float(raw.replace(",", "."))
        if 10 <= v <= 30 and v not in have:
            flags.append(f"Số {raw} không có trong số liệu hệ thống tính.")
    return sorted(set(flags))


# --- Một lượt hỏi đáp --------------------------------------------------------------------------

_lock = threading.Lock()
_busy: dict[str, float] = {}


@dataclass
class Turn:
    ip: str
    question: str
    history_len: int
    messages: list[dict]
    hits: list[Hit]
    retrieval_ms: int
    data: dict
    pool: str  # văn bản chứa mọi con số hợp lệ cho hậu kiểm
    triage: Triage = Triage("tuyen_sinh", False)


def acquire(ip: str) -> None:
    now = time.monotonic()
    with _lock:
        since = _busy.get(ip)
        if since is not None and now - since < settings.AI_TIMEOUT_SEC + 60:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "Mình đang trả lời câu trước của bạn, chờ một chút nhé",
            )
        _busy[ip] = now


def release(ip: str) -> None:
    with _lock:
        _busy.pop(ip, None)


def prepare_turn(db: Session, ip: str, body: AdmissionChatIn) -> Turn:
    question = body.message.strip()
    if not question:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Câu hỏi trống")
    acquire(ip)
    try:
        cat = load_catalog()
        history = [h.model_dump() for h in body.history]
        check = question_check(cat, question, body.check)
        data = admission_data(cat, check)
        t0 = time.monotonic()
        hits = knowledge.search(
            db,
            [],
            search_query(cat, question, history),
            settings.TUTOR_TOP_K,
            get_embedder(),
            source=knowledge.ADMISSION,
        )
        retrieval_ms = round((time.monotonic() - t0) * 1000)
        asked = " ".join(m["content"] for m in history if m["role"] == "user")
        pool = " ".join(
            [json.dumps(data, ensure_ascii=False), question, asked, *(h.content for h in hits)]
        )
        return Turn(
            ip=ip,
            question=question,
            history_len=len(history),
            messages=build_messages(data, history, hits, question),
            hits=hits,
            retrieval_ms=retrieval_ms,
            data=data,
            pool=pool,
            triage=classify(question, "tuyen_sinh"),
        )
    except BaseException:
        release(ip)
        raise


# Model nhỏ hay ghép nhãn với chữ "đỗ" ("khả năng cao đỗ"): sửa lại thành đúng nhãn. Câu hứa chắc
# thật sự ("chắc chắn đỗ", "sẽ trúng tuyển") thì giữ nguyên và cảnh báo người đọc.
LABEL_PASS_RE = re.compile(r"(khả năng (?:cao|thấp))\s+(?:sẽ\s+)?(?:đỗ|trúng tuyển)", re.I)
PROMISE_RE = re.compile(
    r"chắc chắn\s+(?:sẽ\s+)?(?:đỗ|trúng tuyển)|chắc đỗ|sẽ đỗ|sẽ trúng tuyển|đảm bảo\s+(?:đỗ|trúng)"
    r"|đáp ứng điều kiện trúng tuyển",
    re.I,
)


NEGATION_RE = re.compile(r"(?:không|chưa|chẳng|đâu có|không thể)\s+(?:\S+\s+){0,2}$", re.I)


def promises(answer: str) -> bool:
    """Có câu hứa chắc trúng tuyển không bị phủ định ngay trước ("không đảm bảo đỗ" thì không)."""
    return any(
        not NEGATION_RE.search(answer[max(0, m.start() - 30) : m.start()])
        for m in PROMISE_RE.finditer(answer)
    )


def tidy_answer(answer: str, hits: list[Hit] | None = None) -> str:
    labels = [service.doc_label(h, SCOPE) for h in hits or []]
    return service.tidy_citations(LABEL_PASS_RE.sub(lambda m: m.group(1), answer), labels)


def check_answer(answer: str, turn: Turn) -> tuple[list[dict], list[str]]:
    citations, flags = service.check_answer(answer, turn.hits, SCOPE)
    flags = flags + unknown_scores(answer, turn.pool)
    if promises(answer):
        flags.append(
            "Câu trả lời nói như chắc chắn trúng tuyển: điểm chuẩn mỗi năm một khác, hãy xem "
            "đây chỉ là khả năng."
        )
    return citations, sorted(set(flags))


def stream_turn(bind: Engine, turn: Turn, client=None) -> Iterator[str]:
    """SSE: meta (nguồn) → delta… → done | error; sau cùng ghi một dòng ai_runs (user_id NULL)."""
    started = datetime.now(UTC)
    t0 = time.monotonic()
    pieces: list[str] = []
    error: str | None = None
    saved = False
    if turn.triage.crisis:
        client = service.crisis_client()
    client = client or get_stream_client(fake_reply, model=model_for(TASK))
    model = getattr(client, "model", None)
    try:
        yield service.sse(
            "meta",
            {
                "question_id": None,
                "triage": turn.triage.as_dict(),
                "sources": [
                    service.citation(i, h, SCOPE, False) for i, h in enumerate(turn.hits, start=1)
                ],
            },
        )
        try:
            for piece in client.chat_stream(
                turn.messages,
                num_predict=settings.TUTOR_NUM_PREDICT,
                temperature=settings.TUTOR_TEMPERATURE,
            ):
                pieces.append(piece)
                yield service.sse("delta", {"text": piece})
        except AiError as e:
            error = str(e)
            log.warning("Tư vấn tuyển sinh AI lỗi: %s", e)
        raw = "".join(pieces).strip()
        answer = tidy_answer(raw, turn.hits)
        citations, flags = check_answer(answer, turn)
        if turn.triage.crisis:
            flags = []
        last = getattr(client, "last", None)
        if last is not None and last.truncated:
            flags.append("Câu trả lời bị cắt vì quá dài.")
        _save(bind, turn, answer, flags, error, model, started, t0, last)
        saved = True
        if error and not answer:
            yield service.sse(
                "error", {"detail": "Tư vấn viên AI đang bận hoặc chưa bật, bạn thử lại sau nhé."}
            )
        else:
            done = {
                "message_id": None,
                "citations": citations,
                "flags": flags,
                "triage": turn.triage.as_dict(),
            }
            if answer != raw:  # trình duyệt thay phần chữ đã hiện bằng bản đã sửa nhãn
                done["text"] = answer
            yield service.sse("done", done)
    except GeneratorExit:
        if not saved:
            answer = tidy_answer("".join(pieces).strip(), turn.hits)
            _, flags = check_answer(answer, turn)
            _save(bind, turn, answer, flags, "client_closed", model, started, t0, None)
        raise
    finally:
        release(turn.ip)


def _save(bind, turn: Turn, answer, flags, error, model, started, t0, last) -> None:
    try:
        with Session(bind=bind) as db:
            db.add(
                AiRun(
                    user_id=None,
                    course_id=None,
                    task=TASK,
                    trigger=TRIGGER,
                    status="failed" if error and not answer else "ok",
                    model=model,
                    prompt_version=PROMPT_VERSION,
                    input={
                        "question": turn.question,
                        "history_len": turn.history_len,
                        "retrieval_ms": turn.retrieval_ms,
                        "triage": turn.triage.as_dict(),
                        "check": turn.data.get("kết quả đối chiếu điểm"),
                        "prompt_tokens": getattr(last, "prompt_tokens", None),
                        "output_tokens": getattr(last, "output_tokens", None),
                    },
                    output={"answer": answer, "flags": flags},
                    chunk_ids=[h.id for h in turn.hits],
                    errors=[error] if error else None,
                    latency_ms=round((time.monotonic() - t0) * 1000),
                    started_at=started,
                    finished_at=datetime.now(UTC),
                )
            )
            db.commit()
    except Exception:  # không làm hỏng luồng trả lời vì lỗi ghi nhật ký
        log.exception("Không lưu được lượt tư vấn tuyển sinh")
