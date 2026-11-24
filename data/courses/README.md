# Dữ liệu khóa học

Mỗi thư mục con có `course.json` là một khóa. Nạp tất cả bằng `python -m scripts.seed` (chạy trong
`backend/`). Script kiểm tra toàn bộ dữ liệu trước khi ghi; gặp lỗi thì dừng và báo mã gây lỗi,
không ghi gì. Chạy lại nhiều lần không sinh bản ghi trùng.

| Khóa | Thư mục | Chương | Bài | Câu |
|---|---|---|---|---|
| TOEIC Reading: Ngữ pháp Part 5 | `toeic/` | 2 | 3 | 50 |
| SQL cơ bản | `sql/` | 2 | 3 | 50 |

## Các file của một khóa

| File | Nội dung |
|---|---|
| `course.json` | `code`, `title`, `description`, `status` (`draft`, `published`, `hidden`), `ai` (tùy chọn, xem dưới) |
| `skills.json` | Kỹ năng theo thứ tự: `code`, `name`, `description` (AI đọc để hiểu kỹ năng), `prerequisites` (mã kỹ năng học trước) |
| `units.json` | Chương theo thứ tự, mỗi chương có danh sách bài |
| `lessons/<mã bài>.md` | Nội dung bài, markdown, không được trống |
| `questions.json` | Câu hỏi trắc nghiệm 4 phương án |
| `passages.json` | Đoạn văn hoặc bảng dữ liệu dùng chung cho nhiều câu (tùy chọn) |

Bài trong `units.json`:

```json
{
  "code": "sql_select_01",
  "title": "SELECT: lấy cột, sắp xếp và giới hạn kết quả",
  "est_minutes": 20,
  "skills": ["sql_select"],
  "video": null
}
```

- `est_minutes`: thời lượng học dự kiến, AI dùng để xếp kế hoạch vừa số phút mỗi ngày.
- `skills`: kỹ năng bài này dạy (ít nhất một).
- `video`: `null` hoặc `{"provider": "youtube", "id": "<11 ký tự>", "source": "<kênh>", "duration_sec": <giây>}`.

Câu hỏi trong `questions.json`:

```json
{
  "code": "sql_whe_005",
  "skill": "sql_where",
  "lesson": "sql_where_01",
  "passage": "sql_employees",
  "difficulty": 1,
  "content": "Câu nào lấy các nhân viên chưa có thưởng?",
  "options": [
    {"text": "WHERE bonus IS NULL", "correct": true, "rationale": "Kiểm tra NULL phải dùng IS NULL."},
    {"text": "WHERE bonus = NULL", "correct": false, "rationale": "So sánh = với NULL không bao giờ đúng."}
  ],
  "explanation": "NULL nghĩa là không có giá trị ..."
}
```

- Đúng 4 phương án, đúng một phương án đúng. Phương án nào cũng có `rationale`: với phương án nhiễu,
  đó là lỗi tư duy khiến người học chọn nó (AI dùng để giải thích lỗi sai).
- `lesson` (tùy chọn): câu thuộc bài tập trong bài đó. Câu không có `lesson` dùng khi luyện tập, kiểm tra.
- `passage` (tùy chọn): mã đoạn văn hoặc bảng dữ liệu trong `passages.json`.
- `error_code` trong phương án sai (tùy chọn): mã lỗi tư duy, phải có trong `ai.errors` của khóa.
- `difficulty`: 1 dễ, 2 vừa, 3 khó (gắn tay, chưa hiệu chỉnh).
- Mã bài và mã câu là duy nhất trên toàn hệ thống.

Khối `ai` trong `course.json` (tùy chọn; không khai báo thì dùng mặc định, sai tên khóa hoặc giá trị
thì script báo lỗi và không ghi gì):

```json
"ai": {
  "subject": "luyện thi TOEIC Part 5",
  "rapid_guess_ms": 3000,
  "behavior_thresholds": {"rush_sec": 12, "slow_sec": 40},
  "errors": {"wrong_pos": "Nhầm từ loại"}
}
```

- `subject`: AI tự giới thiệu theo môn này; thiếu thì dùng `title`.
- `rapid_guess_ms`: trả lời nhanh hơn mức này là đoán mò; chỉ áp dụng cho câu trả lời từ lúc khai báo.
- `behavior_thresholds`: mức tham khảo riêng của khóa. Các mức có thể khai báo ở
  `backend/app/modules/content/course_config.py`, giá trị mặc định ở
  `backend/app/modules/ai/thresholds.py`.
- `errors`: danh mục lỗi tư duy `{mã: tên}`, để gắn cho phương án sai qua `error_code`.

Câu hoặc bài bị xoá khỏi file sẽ bị ẩn (`status = hidden`), không bị xoá khỏi database.

## Nguồn nội dung

- Câu hỏi do nhóm tự soạn theo dạng đề, **không chép đề ETS hay sách luyện thi**.
- TOEIC: 50 câu lấy từ ngân hàng 210 câu tự soạn của bản trước, thuộc 3 kỹ năng (danh từ,
  trạng từ, thì cơ bản), đủ 3 mức độ khó.
- SQL: 50 câu soạn mới, dùng chung bảng mẫu `employees` (`sql/passages.json`). Đáp án các câu
  tính trên bảng mẫu đã được kiểm bằng cách chạy truy vấn thật trên PostgreSQL 16.
- Video bài giảng TOEIC là video YouTube công khai, nhúng bằng trình phát YouTube, không tải về;
  đã kiểm (tồn tại, cho phép nhúng, đúng thời lượng) ngày 17/11/2026. Khóa SQL chưa có video.

| Bài | Video | Kênh |
|---|---|---|
| Danh từ | `WaQQG-f6gzo` | engVid – ENGLISH with James |
| Trạng từ | `VGYmavJYvA4` | engVid – Learn English with Rebecca |
| Thì cơ bản | `aUJO_0phvbw` | engVid – Learn English with Rebecca |
