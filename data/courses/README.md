# Dữ liệu khóa học

Mỗi thư mục con có `course.json` là một khóa. Nạp tất cả bằng `python -m scripts.seed` (chạy trong
`backend/`). Script kiểm tra toàn bộ dữ liệu trước khi ghi; gặp lỗi thì dừng và báo mã gây lỗi,
không ghi gì. Chạy lại nhiều lần không sinh bản ghi trùng.

| Khóa | Thư mục | Chương | Bài | Kỹ năng | Ngữ liệu | Câu |
|---|---|---|---|---|---|---|
| TOEIC Reading: Ngữ pháp, Từ vựng & Đọc hiểu (Part 5–7) | `toeic/` | 5 | 16 | 16 | 18 | 336 |
| SQL thực chiến với PostgreSQL: Từ cơ bản đến nâng cao | `sql/` | 5 | 12 | 12 | 3 | 240 |
| CMP1074 · Cơ sở lập trình | `cmp1074/` | 2 | 3 | 3 | 0 | 18 |
| COS120 · Cấu trúc dữ liệu và giải thuật | `cos120/` | 2 | 3 | 3 | 0 | 18 |
| COS136 · Phân tích và quản trị cơ sở dữ liệu | `cos136/` | 2 | 3 | 3 | 0 | 18 |
| CMP175 · Lập trình Web | `cmp175/` | 2 | 3 | 3 | 0 | 18 |
| CMP172 · Mạng máy tính | `cmp172/` | 2 | 3 | 3 | 0 | 18 |
| CMP174 · Bảo mật thông tin | `cmp174/` | 2 | 3 | 3 | 0 | 18 |

Sáu khóa gọn mang mã môn HUTECH phục vụ phần định hướng đa môn (Tầng 1, xem `docs/tracks_spec.md`);
mục tiêu chuyên ngành/vai trò và tiên quyết liên môn nằm ở `data/tracks/`.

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
- **TOEIC (`toeic/`):** 336 câu (65 câu bài tập trong bài + 271 câu kho luyện tập/kiểm tra) phủ đủ 16 kỹ năng thuộc 5 chương (Part 5 ngữ pháp & từ vựng thương mại, Part 6 hoàn thành đoạn văn 8 đoạn × 4 chỗ trống, Part 7 đọc hiểu 6 đoạn đơn + 4 cặp đoạn kép), đủ 3 mức độ khó, khai báo 20 mã lỗi tư duy trong `ai.errors`.
- **SQL (`sql/`):** 240 câu (48 câu bài tập trong bài + 192 câu kho luyện tập/kiểm tra) biên soạn theo lộ trình W3Schools, freeCodeCamp và tài liệu PostgreSQL 16; phủ đủ 12 kỹ năng thuộc 5 chương (truy vấn một bảng, hàm & `CASE`, gộp nhóm, JOIN & tập hợp, Subquery/CTE/Window Functions, DML/DDL & Index). Dùng 3 bộ bảng mẫu (`sql/passages.json`); các câu tính toán/truy vấn đã được kiểm chứng chạy thật trên PostgreSQL 16; khai báo 16 mã lỗi tư duy trong `ai.errors`.
- **6 khóa gọn (`cmp1074`, `cos120`, `cos136`, `cmp175`, `cmp172`, `cmp174`):** mỗi khóa 3 bài giảng, 3 kỹ năng nối tiếp nhau và 18 câu (6 câu/kỹ năng: 2 câu bài tập trong bài + 4 câu kho luyện tập, đủ 3 mức khó), 5 mã lỗi tư duy mỗi khóa; nhóm tự soạn theo đề cương môn HUTECH, ví dụ lập trình viết bằng Python. Chưa gắn video.
- Video bài giảng cả hai khóa đều là video YouTube công khai, nhúng bằng trình phát YouTube, không tải về; đã kiểm (tồn tại, cho phép nhúng, khớp thời lượng `duration_sec`) ngày 25/11/2026.

### Video khóa TOEIC (`toeic/`)

| Bài | Video | Kênh |
|---|---|---|
| Danh từ (`pos_noun_01`) | `WaQQG-f6gzo` | engVid – ENGLISH with James |
| Tính từ & phân từ (`pos_adjective_01`) | `4J9vt7dbdvs` | engVid – Adam's English Lessons |
| Trạng từ (`pos_adverb_01`) | `VGYmavJYvA4` | engVid – Learn English with Rebecca |
| Đại từ (`pronoun_01`) | `boxixZkx0WU` | engVid – Learn English with Rebecca |
| Hòa hợp chủ – vị (`verb_sva_01`) | `wq7RYyhwfBA` | engVid – Learn English with Rebecca |
| Thì động từ (`verb_tense_basic_01`) | `aUJO_0phvbw` | engVid – Learn English with Rebecca |
| Câu bị động (`verb_passive_01`) | `C6pHfjH0Efg` | engVid – Adam's English Lessons |
| `to-V`, `V-ing` & phân từ (`verb_nonfinite_01`) | `O0DsFTWlWRI` | engVid – English with Alex |
| Giới từ công sở (`preposition_01`) | `G01SFcou6P4` | engVid – Learn English with Rebecca |
| Liên từ hay giới từ (`conj_vs_prep_01`) | `UFuxlnUeGmg` | engVid – English with Emma |
| Mệnh đề quan hệ (`relative_clause_01`) | `Ht_Lb2djZ4o` | engVid – English with Alex |
| So sánh (`comparative_01`) | `cpQbmdKkNFs` | engVid – Learn English with Rebecca |
| Từ vựng & cụm cố định (`vocab_collocation_01`) | `lvKA9rH_WlU` | engVid – ENGLISH with James |
| Part 6 – Hoàn thành đoạn văn (`p6_text_completion_01`) | `7NZbbc_JzbI` | English Exam Essentials |
| Part 7 – Đọc hiểu đoạn đơn (`p7_single_passage_01`) | `tg1LOFHRTa0` | English Exam Essentials |
| Part 7 – Đọc hiểu đa đoạn (`p7_double_passage_01`) | `HVD7h5VNT5A` | E2 TOEIC |

### Video khóa SQL (`sql/`)

| Bài | Video | Kênh |
|---|---|---|
| SELECT (`sql_select_01`) | `HYD8KjPB9F8` | Alex The Analyst |
| WHERE (`sql_where_01`) | `MARn_mssG4A` | Alex The Analyst |
| Hàm chuỗi, ngày, NULL & CASE (`sql_expressions_01`) | `Twusw__OzA8` | Alex The Analyst |
| Hàm tổng hợp & GROUP BY (`sql_aggregate_01`) | `jOziX0hiHpM` | Alex The Analyst |
| INNER JOIN (`sql_inner_join_01`) | `G3lJAxg1cy8` | Bro Code |
| LEFT/RIGHT/FULL/SELF JOIN (`sql_outer_join_01`) | `9URM1_2S0ho` | Alex The Analyst |
| Toán tử tập hợp (`sql_set_ops_01`) | `lYKkro6rKm0` | Alex The Analyst |
| Subquery & EXISTS (`sql_subquery_01`) | `m1KcNV-Zhmc` | Alex The Analyst |
| CTE / WITH (`sql_cte_01`) | `LJC8277LONg` | Maven Analytics |
| Hàm cửa sổ (`sql_window_01`) | `wp8f2ShK9Ro` | Alex The Analyst |
| DML & Transaction (`sql_dml_01`) | `Oy2NpxfV9ok` | Unwired |
| DDL, Ràng buộc & Index (`sql_ddl_constraints_01`) | `rFssfx37UJw` | Bro Code |
