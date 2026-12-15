"""Phân loại câu hỏi tư vấn bằng từ khóa (không gọi AI) và phát hiện dấu hiệu khủng hoảng.

Chạy trước khi gọi model: câu có dấu hiệu muốn tự làm hại bản thân thì không đưa cho model mà trả
lời cố định kèm đường dây hỗ trợ (data/support/helplines.json) và gợi ý nhờ cán bộ.

Từ khóa viết có dấu; mỗi từ khóa tự có thêm dạng không dấu (sinh viên hay gõ không dấu), trừ từ
khóa bắt đầu bằng "=" (dạng không dấu dễ trùng nghĩa khác, vd "tự tử" / "từ từ" đều là "tu tu");
cụm dài hơn như "muốn tự tử" vẫn có dạng không dấu: báo nhầm còn hơn bỏ sót.
"""

import json
import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

SUPPORT_DIR = Path(__file__).resolve().parents[4] / "data" / "support"

TOPICS = ("hoc_vu", "tai_chinh", "tuyen_sinh", "tam_ly", "khac")
TOPIC_LABELS = {
    "hoc_vu": "Học vụ",
    "tai_chinh": "Tài chính",
    "tuyen_sinh": "Tuyển sinh",
    "tam_ly": "Tâm lý",
    "khac": "Khác",
}

KEYWORDS = {
    "tam_ly": [
        "áp lực",
        "căng thẳng",
        "stress",
        "trầm cảm",
        "lo âu",
        "mất ngủ",
        "chán nản",
        "bất lực",
        "cô đơn",
        "tuyệt vọng",
        "khủng hoảng",
        "mất định hướng",
        "thất vọng về bản thân",
        "không biết làm sao",
        "kiệt sức",
        "muốn bỏ cuộc",
        "sợ bố mẹ",
        "tâm lý",
        "=buồn",
    ],
    "tai_chinh": [
        "học phí",
        "=tiền",
        "thiếu tiền",
        "hết tiền",
        "tiền học",
        "học bổng",
        "vay vốn",
        "vay tiền",
        "khoản vay",
        "được vay",
        "đi vay",
        "vay ngân hàng",
        "miễn giảm",
        "miễn học phí",
        "giảm học phí",
        "trợ cấp",
        "chi phí",
        "làm thêm",
        "kinh tế",
        "gia hạn học phí",
        "đóng học phí",
        "nợ học phí",
        "hộ nghèo",
        "cận nghèo",
    ],
    "tuyen_sinh": [
        "tuyển sinh",
        "xét tuyển",
        "điểm chuẩn",
        "tổ hợp",
        "nguyện vọng",
        "thi thpt",
        "điểm sàn",
        "chỉ tiêu",
        "học bạ",
        "điểm ưu tiên",
        "khu vực ưu tiên",
        "ngành nào",
        "chọn ngành",
        "đánh giá năng lực",
        "trúng tuyển",
        "=đậu",
        "=đỗ",
    ],
    "hoc_vu": [
        "gpa",
        "điểm",
        "nợ môn",
        "rớt môn",
        "trượt môn",
        "học lại",
        "cải thiện",
        "tín chỉ",
        "cảnh báo",
        "buộc thôi học",
        "thôi học",
        "tốt nghiệp",
        "đăng ký môn",
        "đăng ký học phần",
        "bảo lưu",
        "xếp loại",
        "học kỳ",
        "tiên quyết",
        "học phần",
        "bảng điểm",
        "môn",
    ],
}

CRISIS = [
    "=tự tử",
    "muốn tự tử",
    "định tự tử",
    "nghĩ đến tự tử",
    "nghĩ tới tự tử",
    "tự sát",
    "muốn chết",
    "không muốn sống",
    "chẳng muốn sống",
    "kết thúc cuộc đời",
    "kết thúc tất cả",
    "tự làm hại",
    "làm hại bản thân",
    "rạch tay",
    "=cắt tay",
    "nhảy lầu",
    "nhảy cầu",
    "uống thuốc ngủ",
    "chết cho xong",
    "chết quách",
    "biến mất mãi mãi",
    "sống không còn ý nghĩa",
    "không còn lý do để sống",
    "suicide",
    "kill myself",
]


def fold(text: str) -> str:
    """Bỏ dấu tiếng Việt, chữ thường."""
    text = unicodedata.normalize("NFD", text.lower().replace("đ", "d").replace("Đ", "d"))
    return "".join(c for c in text if unicodedata.category(c) != "Mn")


def _pattern(words: list[str]) -> re.Pattern:
    forms: set[str] = set()
    for w in words:
        accent_only = w.startswith("=")
        w = unicodedata.normalize("NFC", w.lstrip("=").lower())
        forms.add(w)
        if not accent_only:
            forms.add(fold(w))
    alt = "|".join(sorted((re.escape(f) for f in forms), key=len, reverse=True))
    return re.compile(rf"(?<!\w)(?:{alt})(?!\w)")


_TOPIC_RES = {t: _pattern(ws) for t, ws in KEYWORDS.items()}
_CRISIS_RE = _pattern(CRISIS)


@dataclass(frozen=True)
class Triage:
    topic: str
    crisis: bool

    @property
    def label(self) -> str:
        return TOPIC_LABELS[self.topic]

    def as_dict(self) -> dict:
        return {"topic": self.topic, "label": self.label, "crisis": self.crisis}


def classify(text: str, default: str = "khac") -> Triage:
    """Chủ đề có nhiều từ khóa khớp nhất; hòa thì theo thứ tự tam_ly > tai_chinh > tuyen_sinh >
    hoc_vu (câu "rớt môn, sợ bố mẹ, áp lực" cần được để ý phần tâm lý trước)."""
    text = unicodedata.normalize("NFC", text.lower())
    if _CRISIS_RE.search(text):
        return Triage("tam_ly", True)
    counts = {t: len(r.findall(text)) for t, r in _TOPIC_RES.items()}
    best = max(counts, key=lambda t: counts[t])  # dict giữ thứ tự KEYWORDS khi hòa
    return Triage(best if counts[best] else default, False)


@lru_cache
def load_helplines(path: Path | None = None) -> dict:
    with (path or SUPPORT_DIR / "helplines.json").open(encoding="utf-8") as f:
        return json.load(f)


def crisis_reply() -> str:
    """Câu trả lời cố định khi có dấu hiệu khủng hoảng; số điện thoại chỉ lấy từ helplines.json."""
    data = load_helplines()
    em = data["emergency"]
    lines = "\n".join(f"- {x['name']}: **{x['phone']}** ({x['hours']})" for x in data["lines"])
    return (
        "Mình rất tiếc khi bạn đang phải trải qua cảm giác này. Bạn không một mình, và việc bạn "
        "nói ra là rất đáng quý.\n\n"
        f"Nếu bạn đang gặp nguy hiểm ngay lúc này, hãy gọi **{em['phone']}** "
        f"({em['name'].lower()}) "
        "hoặc nhờ người ở gần đưa bạn tới cơ sở y tế gần nhất.\n\n"
        f"Bạn có thể nói chuyện ngay với người được đào tạo để lắng nghe:\n{lines}\n\n"
        "Bạn cũng có thể bấm **Nhờ cán bộ hỗ trợ** ngay dưới đây để cán bộ tư vấn của khoa liên hệ "
        "với bạn. Nếu được, hãy nói với một người bạn tin tưởng ngay bây giờ. Chuyện học hành hay "
        "tiền bạc đều có cách giải quyết, mình sẽ cùng bạn tính sau."
    )
