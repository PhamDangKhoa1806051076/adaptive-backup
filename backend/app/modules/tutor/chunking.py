"""Cắt nội dung khóa học thành đoạn ngắn cho kho tri thức (RAG).

Bài giảng cắt theo mục `##` (mục quá dài thì cắt tiếp theo đoạn văn, khối code giữ nguyên),
mỗi đoạn mang tên mục để model và người đọc biết đoạn trích nằm ở đâu. Lời giải câu hỏi là một
đoạn riêng gồm đề, đáp án đúng và giải thích.
"""

import hashlib
import re
from dataclasses import dataclass

MAX_CHARS = 1200  # ~300-400 token tiếng Việt: 4 đoạn trích vẫn vừa ngữ cảnh 8192
MIN_CHARS = 80  # đoạn ngắn hơn thì gộp vào đoạn trước cùng mục

HEADING_RE = re.compile(r"^(#{1,3})\s+(.+?)\s*#*\s*$")


@dataclass
class Piece:
    heading: str  # tên mục, rỗng nếu là phần mở đầu bài
    text: str


def content_hash(*parts: str) -> str:
    return hashlib.sha256("\x1f".join(parts).encode()).hexdigest()


def _blocks(text: str) -> list[str]:
    """Tách theo dòng trống nhưng không cắt ngang khối ``` code."""
    blocks: list[str] = []
    cur: list[str] = []
    in_code = False
    for line in text.splitlines():
        if line.strip().startswith("```"):
            in_code = not in_code
        if not line.strip() and not in_code:
            if cur:
                blocks.append("\n".join(cur))
                cur = []
            continue
        cur.append(line)
    if cur:
        blocks.append("\n".join(cur))
    return blocks


def _pack(blocks: list[str], max_chars: int) -> list[str]:
    """Ghép các khối liên tiếp thành đoạn không quá max_chars (một khối quá dài đứng riêng)."""
    out: list[str] = []
    cur = ""
    for b in blocks:
        if cur and len(cur) + 2 + len(b) > max_chars:
            out.append(cur)
            cur = b
        else:
            cur = f"{cur}\n\n{b}" if cur else b
    if cur:
        out.append(cur)
    # đoạn cuối quá ngắn thì nhập vào đoạn trước
    if len(out) > 1 and len(out[-1]) < MIN_CHARS:
        tail = out.pop()
        out[-1] = f"{out[-1]}\n\n{tail}"
    return out


def split_markdown(body: str, max_chars: int = MAX_CHARS) -> list[Piece]:
    """Cắt bài giảng markdown thành các đoạn theo mục `##`/`###`; tiêu đề `#` của bài bị bỏ."""
    sections: list[tuple[str, list[str]]] = [("", [])]
    in_code = False
    for line in body.splitlines():
        if line.strip().startswith("```"):
            in_code = not in_code
        m = None if in_code else HEADING_RE.match(line)
        if m and len(m.group(1)) == 1:
            continue  # tiêu đề bài, đã có trong locator
        if m:
            sections.append((m.group(2).strip(), []))
        else:
            sections[-1][1].append(line)
    pieces: list[Piece] = []
    for heading, lines in sections:
        text = "\n".join(lines).strip()
        if not text:
            continue
        for part in _pack(_blocks(text), max_chars):
            pieces.append(Piece(heading=heading, text=part.strip()))
    return pieces


def question_text(content: str, options: list[tuple[str, str, bool]], explanation: str) -> str:
    """Đoạn tri thức từ một câu hỏi: đề, đáp án đúng, lời giải. options: (nhãn, nội dung, đúng)."""
    right = [f"{label}. {text}" for label, text, ok in options if ok]
    lines = [f"Câu hỏi: {content.strip()}"]
    if right:
        lines.append("Đáp án đúng: " + "; ".join(right))
    lines.append(f"Lời giải: {explanation.strip()}")
    return "\n".join(lines)
