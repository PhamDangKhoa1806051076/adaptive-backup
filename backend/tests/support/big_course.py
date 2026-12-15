"""Khóa giả cỡ lớn để chứng minh: nạp khóa mới chỉ cần file dữ liệu, không phải sửa code."""

import json
from pathlib import Path

N = 12  # 12 kỹ năng, 12 bài
QUESTIONS_PER_SKILL = 30


def write_big_course(root: Path, with_video: bool = False, ai: dict | None = None) -> Path:
    d = root / "lon"
    (d / "lessons").mkdir(parents=True)
    course = {"code": "lon", "title": "Khóa lớn", "status": "published"}
    if ai is not None:
        course["ai"] = ai
    skills = [
        {
            "code": f"ky_nang_{i:02}",
            "name": f"Kỹ năng số {i}",
            "description": "Mô tả",
            "prerequisites": [f"ky_nang_{i - 1:02}"] if i else [],
        }
        for i in range(N)
    ]
    units = []
    for u in range(4):
        lessons = []
        for k in range(3):
            i = u * 3 + k
            code = f"bai_{i:02}"
            (d / "lessons" / f"{code}.md").write_text("# Bài\n\nNội dung.", "utf-8")
            video = {
                "provider": "youtube",
                "id": "WaQQG-f6gzo",
                "source": "kênh",
                "duration_sec": 600,
            }
            lessons.append(
                {
                    "code": code,
                    "title": f"Bài {i}",
                    "est_minutes": 15,
                    "skills": [f"ky_nang_{i:02}"],
                    "video": video if with_video else None,
                }
            )
        units.append({"code": f"chuong_{u}", "title": f"Chương {u}", "lessons": lessons})
    questions = []
    for i in range(N):
        for j in range(QUESTIONS_PER_SKILL):
            q = {
                "code": f"cau_{i:02}_{j:02}",
                "skill": f"ky_nang_{i:02}",
                "difficulty": 1 + j % 3,
                "content": f"Câu {j}?",
                "options": [
                    {"text": f"Phương án {o}", "correct": o == 0, "rationale": "Lý do"}
                    for o in range(4)
                ],
                "explanation": "Giải thích",
            }
            if j < 4:
                q["lesson"] = f"bai_{i:02}"
            if j % 2:
                q["passage"] = "doan_van"
            if ai and ai.get("errors"):
                q["options"][1]["error_code"] = next(iter(ai["errors"]))
            questions.append(q)
    for name, data in (
        ("course", course),
        ("skills", skills),
        ("units", units),
        ("questions", questions),
        ("passages", [{"code": "doan_van", "content": "Một đoạn văn."}]),
    ):
        (d / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False), "utf-8")
    return d
