# Đặc tả & Kế hoạch triển khai: Định hướng Người học đa môn (Ma trận Gần – Xa)

> **Ngày cập nhật:** 29/11/2026 · **Mốc bàn giao:** Báo cáo & Demo giảng viên **Thứ 3 (01/12/2026)**
>
> **Mục đích tài liệu:** Tài liệu giao việc đầy đủ (*self-contained specification*) để phân công nhóm triển khai song song phần **Người học** (Backend, Học liệu 6 môn mới, Frontend, Cố vấn AI & Demo) mà không lệch cấu trúc dữ liệu hay API.
>
> **Phạm vi:** Tập trung 100% vào phía **Người học** (bọc thêm Tầng 1 vĩ mô bên ngoài lõi 3 trụ AI đã xây ở Tầng 2). Giao diện Giảng viên / Cố vấn học tập để lại sau mốc Thứ 3 (vẫn giữ nguyên các API giảng viên hiện có).

---

## MỤC LỤC NHANH

1. [Tổng quan sản phẩm & Hành trình Người học (UX)](#1-tổng-quan-sản-phẩm--hành-trình-người-học-ux)
2. [Bộ 8 môn chuẩn sơ đồ HUTECH, 6 mục tiêu & Bộ Vector 7 chiều](#2-bộ-8-môn-chuẩn-sơ-đồ-hutech-6-mục-tiêu--bộ-vector-7-chiều)
3. [Đặc tả kỹ thuật Backend & Hợp đồng API (chốt cứng cho BE/FE)](#3-đặc-tả-kỹ-thuật-backend--hợp-đồng-api-chốt-cứng-cho-befe)
4. [Đề cương chi tiết 6 khóa học gọn mới (cho người soạn học liệu)](#4-đề-cương-chi-tiết-6-khóa-học-gọn-mới-cho-người-soạn-học-liệu)
5. [Đặc tả giao diện Frontend (`luma` UI)](#5-đặc-tả-giao-diện-frontend-luma-ui)
6. [Phân công 4 gói việc song song (Work Packages) & Lộ trình tới Thứ 3](#6-phân-công-4-gói-việc-song-song-work-packages--lộ-trình-tới-thứ-3)

---

## 1. Tổng quan sản phẩm & Hành trình Người học (UX)

### 1.1. Bài toán & Kiến trúc 2 tầng

Giải quyết đúng gợi ý của giảng viên: một sinh viên học ngành CNTT (hoặc người học muốn theo nghề Backend / Frontend) đứng trước nhiều môn học nhưng **chưa biết môn nào quan trọng (nằm gần mục tiêu), môn nào ít quan trọng (nằm xa), môn nào là tiên quyết phải học trước**.

Hệ thống giữ nguyên 100% phần lõi học sâu trong từng khóa học (**Tầng 2**) và bọc thêm tầng định hướng đa môn ở ngoài (**Tầng 1**):

```mermaid
flowchart TD
    subgraph T1["TẦNG 1 - VĨ MÔ (Xây mới): Định hướng Chuyên ngành & Vai trò"]
        A["Chọn Chuyên ngành (4) hoặc Vai trò (2) + Khai báo nền tảng"]
        B["Ma trận & Vector Gần - Xa + Đồ thị tiên quyết 8 môn"]
        C["Cố vấn AI cấp chương trình (Gợi ý & Cảnh báo liên môn)"]
        A --> B
        B <--> C
    end

    subgraph T2["TẦNG 2 - VI MÔ (Giữ nguyên 100%): Học sâu từng môn"]
        D["Bài giảng & Luyện tập (learning, practice)"]
        E["Phân tích hành vi (behavior)"]
        F["Đánh giá năng lực (mastery)"]
        G["Lộ trình tuần trong môn (plan)"]
        D --> E --> F --> G
    end

    B -->|"Bấm vào môn để học"| D
    F -->|"Đạt chuẩn >= 70% -> Chuyển xanh & mở khóa môn sau"| B
    E -->|"Thói quen xấu / kỹ năng yếu -> Cảnh báo liên môn"| C
```

### 1.2. Hành trình sử dụng của Người học (5 bước)

1. **Chọn mục tiêu định hướng:** Tại `/dinh-huong` (hoặc thẻ gợi ý trên Dashboard `/`), người học chọn 1 mục tiêu thuộc 2 nhóm:
   - **Chuyên ngành đại học (CNTT – HUTECH):** *Công nghệ phần mềm*, *Hệ thống thông tin*, *Mạng máy tính*, *An ninh mạng*.
   - **Vai trò nghề nghiệp:** *Backend Developer*, *Frontend Developer*.
2. **Xem Bản đồ / Ma trận Gần – Xa:**
   - **Chế độ Bản đồ đồng tâm (mặc định):** Tâm là mục tiêu; **Vòng 1 (Gần nhất)** = môn quan trọng đã đủ tiên quyết (học ngay); **Vòng 2 (Giữa)** = môn quan trọng đang chờ tiên quyết (có mũi tên nối từ môn tiên quyết) hoặc môn quan trọng bậc hai; **Vòng 3 (Xa)** = môn bổ trợ/không bắt buộc. Môn **Đã vững** hiện màu xanh và bật sáng đường mở khóa.
   - **Chế độ Ma trận 2 trục:** Lưới *Mức độ quan trọng (Cốt lõi / Quan trọng / Bổ trợ)* × *Trạng thái sẵn sàng (Học ngay / Chờ tiên quyết / Đã vững)*.
   - **Chế độ Xem thử đổi hướng (*What-if*):** Bấm chọn tạm chuyên ngành/vai trò khác để xem 8 môn tự động đổi vòng gần–xa ngay lập tức mà không ghi đè lựa chọn gốc cho tới khi bấm *"Chọn làm mục tiêu chính"*.
3. **Bấm vào 1 môn để xem chi tiết & nhận hỗ trợ:**
   - Panel bên phải hiển thị: mã môn trường (`CMP1074`, `COS135`…), độ tương đồng Vector (%), vai trò trong ngành, danh sách tiên quyết (xanh = đã đạt / cam = còn thiếu), tiến độ thật hiện tại.
   - **Nếu đã đủ tiên quyết:** Nút chính **"Vào học môn này"** (đi tới `/lo-trinh?course=<id>` hoặc `/thu-vien?course=<id>`) + nút phụ **"Đánh dấu đã nắm vững"** (dành cho người đã học qua trước đó).
   - **Nếu thiếu tiên quyết:** Hiện hộp **cảnh báo hỗ trợ mềm** (*"Bạn nên nắm [Môn A] trước khi học môn này"* kèm nút nhảy thẳng sang `[Môn A]`), vẫn cho phép đánh dấu đã biết nền tảng hoặc xem thử nội dung.
4. **Đọc Gợi ý hỗ trợ từ Cố vấn AI:**
   - Hộp Cố vấn nằm dưới/cạnh bản đồ trình bày 3 ý gọn có dẫn chứng số liệu: *(a) Nên tập trung môn nào ngay lúc này và vì sao*, *(b) Cảnh báo lỗ hổng kiến thức hoặc thói quen từ các môn đang học*, *(c) Môn nào ở vòng ngoài chưa cần vội*.
   - Luôn hiện bản tổng hợp tức thời từ hệ thống (< 100ms), kèm nút **"Phân tích sâu bằng AI"** gọi local LLM (`qwen3`) có lưu cache.
5. **Học thật → Tự cập nhật Bản đồ:**
   - Khi người học luyện tập và đạt năng lực tốt ở môn tiên quyết (ví dụ `CMP1074`), quay lại `/dinh-huong` môn đó tự chuyển sang **Đã vững**, mũi tên mở khóa sáng xanh và các môn kế tiếp (`COS120`, `CMP175`, `CMP172`) tự dịch chuyển vào **Vòng 1 (Gần nhất)**.

---

## 2. Bộ 8 môn chuẩn sơ đồ HUTECH, 6 mục tiêu & Bộ Vector 7 chiều

### 2.1. Danh sách 8 môn học

> **Quy tắc bất biến:** Giữ nguyên `course.code` của 2 khóa đã có trong DB là `sql` và `toeic` để **không hỏng bất kỳ test, script seed hay eval nào hiện tại**. Mã môn trường (`COS135`, `ENC`) được lưu làm `subject_code` để hiển thị trên giao diện Ma trận.

| # | `subject_code` | `course.code` (DB) | Tên môn học | Học liệu | Tiên quyết (`course.code`) |
|---|---|---|---|---|---|
| 1 | `CMP1074` | `cmp1074` | Cơ sở lập trình | Mới (gọn: 3 bài, 18 câu) | — |
| 2 | `COS120` | `cos120` | Cấu trúc dữ liệu và giải thuật | Mới (gọn: 3 bài, 18 câu) | `cmp1074` |
| 3 | `COS135` | `sql` *(giữ nguyên)* | Nhập môn cơ sở dữ liệu (SQL) | **Có sẵn (12 bài, 240 câu)** | `cos120` |
| 4 | `COS136` | `cos136` | Phân tích và quản trị cơ sở dữ liệu | Mới (gọn: 3 bài, 18 câu) | `sql` |
| 5 | `CMP175` | `cmp175` | Lập trình Web | Mới (gọn: 3 bài, 18 câu) | `cmp1074` |
| 6 | `CMP172` | `cmp172` | Mạng máy tính | Mới (gọn: 3 bài, 18 câu) | `cmp1074` |
| 7 | `CMP174` | `cmp174` | Bảo mật thông tin | Mới (gọn: 3 bài, 18 câu) | `cmp172` |
| 8 | `ENC` | `toeic` *(giữ nguyên)* | Anh ngữ / Chuẩn đầu ra TOEIC | **Có sẵn (16 bài, 336 câu)** | — |

**Đồ thị tiên quyết liên môn (DAG):**

```mermaid
flowchart LR
    PB["CMP1074 - Cơ sở lập trình"]
    DSA["COS120 - Cấu trúc dữ liệu & GT"]
    SQL["COS135 - Nhập môn CSDL (SQL)"]
    DBA["COS136 - Phân tích & quản trị CSDL"]
    WEB["CMP175 - Lập trình Web"]
    NET["CMP172 - Mạng máy tính"]
    SEC["CMP174 - Bảo mật thông tin"]
    ENG["ENC - Anh ngữ / TOEIC"]

    PB --> DSA --> SQL --> DBA
    PB --> WEB
    PB --> NET --> SEC
```

### 2.2. Ma trận trọng số Mục tiêu × Môn học (`importance` & `weight`)

Quy ước mức `importance` → `weight`:
- `core` (Cốt lõi) = `1.00`
- `important` (Quan trọng) = `0.65`
- `elective` (Bổ trợ) = `0.25`
- `optional` (Không bắt buộc) = `0.05`

| `course.code` | `cnpm` (CNPM) | `httt` (HTTT) | `mang` (Mạng MT) | `an_ninh_mang` (ANM) | `backend` (Backend) | `frontend` (Frontend) |
|---|---|---|---|---|---|---|
| `cmp1074` | `core` (1.0) | `core` (1.0) | `core` (1.0) | `core` (1.0) | `core` (1.0) | `core` (1.0) |
| `cos120` | `core` (1.0) | `important` (0.65) | `elective` (0.25) | `important` (0.65) | `core` (1.0) | `important` (0.65) |
| `sql` (`COS135`) | `core` (1.0) | `core` (1.0) | `elective` (0.25) | `important` (0.65) | `core` (1.0) | `elective` (0.25) |
| `cos136` | `important` (0.65) | `core` (1.0) | `optional` (0.05) | `elective` (0.25) | `core` (1.0) | `optional` (0.05) |
| `cmp175` | `core` (1.0) | `important` (0.65) | `optional` (0.05) | `elective` (0.25) | `core` (1.0) | `core` (1.0) |
| `cmp172` | `elective` (0.25) | `elective` (0.25) | `core` (1.0) | `core` (1.0) | `important` (0.65) | `optional` (0.05) |
| `cmp174` | `elective` (0.25) | `elective` (0.25) | `important` (0.65) | `core` (1.0) | `important` (0.65) | `optional` (0.05) |
| `toeic` (`ENC`) | `important` (0.65) | `important` (0.65) | `important` (0.65) | `important` (0.65) | `elective` (0.25) | `elective` (0.25) |

### 2.3. Bộ Vector năng lực 7 chiều (dùng trực tiếp cho `data/tracks/tracks.json`)

7 chiều theo thứ tự cố định: `[prog, dsa, db_sql, web, network, security, english]` (thang `0..5`):

**Vector của 8 môn học:**
- `cmp1074`: `[5, 2, 1, 1, 1, 1, 0]`
- `cos120`: `[4, 5, 1, 1, 1, 2, 0]`
- `sql`: `[2, 1, 5, 2, 0, 1, 0]`
- `cos136`: `[1, 1, 5, 1, 1, 2, 0]`
- `cmp175`: `[3, 1, 2, 5, 1, 1, 0]`
- `cmp172`: `[1, 1, 0, 1, 5, 3, 0]`
- `cmp174`: `[2, 1, 1, 1, 4, 5, 0]`
- `toeic`: `[0, 0, 0, 0, 0, 0, 5]`

**Vector của 6 mục tiêu:**
- `cnpm` (*Công nghệ phần mềm*, `major`): `[5, 4, 4, 5, 1, 2, 3]`
- `httt` (*Hệ thống thông tin*, `major`): `[4, 3, 5, 3, 1, 2, 3]`
- `mang` (*Mạng máy tính*, `major`): `[3, 2, 1, 1, 5, 4, 3]`
- `an_ninh_mang` (*An ninh mạng*, `major`): `[4, 3, 3, 2, 5, 5, 3]`
- `backend` (*Backend Developer*, `career`): `[5, 4, 5, 4, 3, 3, 2]`
- `frontend` (*Frontend Developer*, `career`): `[4, 2, 1, 5, 1, 1, 2]`

### 2.4. Công thức tính Ma trận Gần – Xa (chuẩn để code `matrix.py` & viết unit test)

1. **Cosine Similarity** giữa vector mục tiêu $\vec{v}_r$ và vector môn $\vec{v}_c$:
   $$\text{sim}(r, c) = \frac{\vec{v}_r \cdot \vec{v}_c}{\|\vec{v}_r\| \, \|\vec{v}_c\|} \in [0, 1]$$
   *(Nếu một vector toàn `0`, trả về `0.0`.)*
2. **Độ liên quan trực tiếp:**
   $$R(r, c) = 0.70 \cdot w(r, c) + 0.30 \cdot \text{sim}(r, c)$$
3. **Lan truyền ngược theo DAG tiên quyết** (tính theo thứ tự ngược topo từ lá về gốc):
   $$I_{\text{eff}}(r, c) = \max\Big(R(r, c),\; \max_{k \in \text{dependents}(c)} \big(0.92 \cdot I_{\text{eff}}(r, k)\big)\Big)$$
4. **Trạng thái hoàn thành & Độ sâu tiên quyết của người học $u$:**
   - `is_completed(u, c)` = `True` nếu `is_background_known == True` **hoặc** `mastery_ratio >= 0.70`.
   - Với các tiên quyết $p$ của môn $c$:
     - Nếu không có tiên quyết nào chưa hoàn thành → `depth(u, c) = 0`, `readiness = "ready"` (hoặc `"in_progress"` nếu đã có bài làm/bài học dở).
     - Ngược lại → `depth(u, c) = 1 + max(depth(u, p) với mọi p chưa hoàn thành)`, `readiness = "locked"`.
   - Nếu `is_completed(u, c)` → `readiness = "completed"`.
5. **Điểm khoảng cách tới tâm** $D(u, r, c) \in [0, 1]$ (số càng nhỏ → càng **GẦN**):
   - Nếu `is_completed`: $D = 0.0$ (xếp vào nhóm `ring = "completed"`).
   - Ngược lại:
     $$D(u, r, c) = \text{round}\Big(0.55 \cdot (1 - I_{\text{eff}}(r, c)) + 0.30 \cdot \min\Big(1,\; \frac{\text{depth}(u, c)}{2}\Big) + 0.15 \cdot m(u, c),\; 4\Big)$$
6. **Phân vòng (`ring`):**
   - `completed`: `is_completed == True`
   - `near` (*Vòng 1 — Gần nhất / Học ngay*): chưa xong, `depth == 0` và $I_{\text{eff}} \ge 0.55$
   - `mid` (*Vòng 2 — Vòng giữa / Học tiếp theo*): chưa xong, không thuộc `near`, và ($I_{\text{eff}} \ge 0.45$ **hoặc** có ít nhất 1 môn phụ thuộc có $I_{\text{eff}} \ge 0.55$)
   - `far` (*Vòng 3 — Vòng ngoài / Xa – Bổ trợ*): các môn còn lại ($I_{\text{eff}} < 0.45$)
7. **Sắp xếp ưu tiên trong từng vòng:** tăng dần theo `(distance, -effective_importance, position)`.

---

## 3. Đặc tả kỹ thuật Backend & Hợp đồng API (chốt cứng cho BE/FE)

### 3.1. Database — Migration `0005_tracks.py`

- **Revision ID:** `0005_tracks` · **Down revision:** `0004_behavior_feedback`
- **Model file:** `backend/app/models/track.py` (nhớ import `track` vào `backend/app/models/__init__.py` để Alembic & `pytest` nhận diện).
- **6 bảng mới:**

1. **`tracks`**
   - `id` (PK, Integer)
   - `code` (String(50), unique, not null)
   - `title` (String(200), not null)
   - `description` (Text, not null)
   - `kind` (Text, not null, `CHECK kind IN ('major', 'career')`)
   - `skill_vector` (JSONB, not null, default `'[]'::jsonb`)
   - `position` (SmallInteger, not null, default 1)
   - `status` (Text, not null, default `'published'`, `CHECK status IN ('draft', 'published', 'hidden')`)
   - `created_at` (DateTime(timezone=True))

2. **`track_courses`**
   - `track_id` (PK, FK `tracks.id` ON DELETE CASCADE)
   - `course_id` (PK, FK `courses.id` ON DELETE CASCADE)
   - `subject_code` (String(30), not null — vd `'COS135'`, `'ENC'`, `'CMP1074'`)
   - `importance` (Text, not null, `CHECK importance IN ('core', 'important', 'elective', 'optional')`)
   - `weight` (Float, not null, `CHECK weight >= 0 AND weight <= 1`)
   - `course_vector` (JSONB, not null, default `'[]'::jsonb`)
   - `position` (SmallInteger, not null, default 1)
   - `reason` (Text, not null — giải thích 1 câu vì sao môn này quan trọng/bổ trợ trong track)

3. **`course_prerequisites`**
   - `course_id` (PK, FK `courses.id` ON DELETE CASCADE)
   - `prerequisite_course_id` (PK, FK `courses.id` ON DELETE CASCADE)
   - `min_mastery_ratio` (Float, not null, default `0.7`, `CHECK min_mastery_ratio > 0 AND min_mastery_ratio <= 1`)
   - Constraint: `CHECK course_id <> prerequisite_course_id`

4. **`user_tracks`**
   - `id` (PK, Integer)
   - `user_id` (FK `users.id` ON DELETE CASCADE, unique, not null)
   - `track_id` (FK `tracks.id` ON DELETE RESTRICT, not null)
   - `updated_at` (DateTime(timezone=True))

5. **`user_course_background`**
   - `user_id` (PK, FK `users.id` ON DELETE CASCADE)
   - `course_id` (PK, FK `courses.id` ON DELETE CASCADE)
   - `status` (Text, not null, default `'self_known'`, `CHECK status IN ('self_known', 'placement_passed')`)
   - `updated_at` (DateTime(timezone=True))

6. **`track_advices`**
   - `id` (PK, Integer)
   - `user_id` (FK `users.id` ON DELETE CASCADE, not null)
   - `track_id` (FK `tracks.id` ON DELETE CASCADE, not null)
   - `fingerprint` (String(64), not null)
   - `source` (Text, not null, `CHECK source IN ('ai', 'fallback')`)
   - `model` (String(100), nullable)
   - `content` (JSONB, not null)
   - `created_at` (DateTime(timezone=True))
   - Index: `ix_track_advices_user_track_created` trên `(user_id, track_id, created_at DESC)`

### 3.2. Công thức đọc tiến độ thực tế từ tầng vi mô (`service.py`)

Với mỗi khóa học $c$ của người học $u$:
- **Số bài giảng đã hoàn thành:** đếm `LessonProgress` có `completed_at IS NOT NULL` trên tổng số bài `status = 'active'` của khóa (`completed_lessons`, `total_lessons`).
- **Tỉ lệ kỹ năng đã đánh giá (`skill_mastery`):** lấy bản `SkillAssessment` mới nhất mỗi kỹ năng thuộc khóa (dùng chung thang điểm ở Frontend: `not_started = 0.0`, `attempted = 0.25`, `familiar = 0.50`, `proficient = 0.85`, `mastered = 1.0`). Nếu khóa chưa có `SkillAssessment` nhưng đã có `Attempt` hợp lệ (không đoán mò), tính dự phòng theo tỉ lệ đúng của các câu đã trả lời (nhân tối đa `0.7` nếu chưa đủ 10 câu).
- **Gộp thành `mastery_ratio`:**
  - Nếu có bản ghi trong `user_course_background` → `mastery_ratio = 1.0`, `is_background_known = True`.
  - Nếu đã có đánh giá kỹ năng (`assessed_skills > 0`) → `mastery_ratio = 0.75 * avg_skill_score + 0.25 * lesson_ratio` (trên tổng số kỹ năng của khóa).
  - Nếu mới chỉ xem bài giảng, chưa làm bài tập → `mastery_ratio = 0.35 * lesson_ratio` (chỉ đọc lý thuyết chưa đủ để coi là đã vững mở khóa).
  - Làm tròn 2 chữ số thập phân (`0.00..1.00`).
- **Tín hiệu cho Cố vấn AI (`advisor.py`):** gom thêm tối đa 2 kỹ năng yếu nhất (`attempted`/`familiar`) và tối đa 2 nhận định hành vi (`behavior_insights` có `severity in ('high', 'medium')`) ở các khóa người học đang học.

### 3.3. Cấu trúc dữ liệu JSON (`data/tracks/`)

1. **`data/tracks/prerequisites.json`:**
```json
[
  {"course": "cos120", "prerequisite": "cmp1074", "min_mastery_ratio": 0.7},
  {"course": "sql", "prerequisite": "cos120", "min_mastery_ratio": 0.7},
  {"course": "cos136", "prerequisite": "sql", "min_mastery_ratio": 0.7},
  {"course": "cmp175", "prerequisite": "cmp1074", "min_mastery_ratio": 0.7},
  {"course": "cmp172", "prerequisite": "cmp1074", "min_mastery_ratio": 0.7},
  {"course": "cmp174", "prerequisite": "cmp172", "min_mastery_ratio": 0.7}
]
```

2. **`data/tracks/tracks.json`:**
```json
{
  "courses": {
    "cmp1074": {"subject_code": "CMP1074", "vector": [5, 2, 1, 1, 1, 1, 0]},
    "cos120":  {"subject_code": "COS120",  "vector": [4, 5, 1, 1, 1, 2, 0]},
    "sql":     {"subject_code": "COS135",  "vector": [2, 1, 5, 2, 0, 1, 0]},
    "cos136":  {"subject_code": "COS136",  "vector": [1, 1, 5, 1, 1, 2, 0]},
    "cmp175":  {"subject_code": "CMP175",  "vector": [3, 1, 2, 5, 1, 1, 0]},
    "cmp172":  {"subject_code": "CMP172",  "vector": [1, 1, 0, 1, 5, 3, 0]},
    "cmp174":  {"subject_code": "CMP174",  "vector": [2, 1, 1, 1, 4, 5, 0]},
    "toeic":   {"subject_code": "ENC",     "vector": [0, 0, 0, 0, 0, 0, 5]}
  },
  "tracks": [
    {
      "code": "cnpm",
      "title": "Công nghệ phần mềm",
      "kind": "major",
      "description": "Định hướng xây dựng, thiết kế và phát triển hệ thống phần mềm hoàn chỉnh.",
      "vector": [5, 4, 4, 5, 1, 2, 3],
      "courses": [
        {"course": "cmp1074", "importance": "core", "reason": "Nền tảng tư duy lập trình bắt buộc cho mọi môn chuyên ngành."},
        {"course": "cos120",  "importance": "core", "reason": "Tư duy cấu trúc dữ liệu và giải thuật cốt lõi khi thiết kế phần mềm."},
        {"course": "sql",     "importance": "core", "reason": "Lưu trữ và truy vấn dữ liệu là thành phần không thể thiếu của phần mềm."},
        {"course": "cmp175",  "importance": "core", "reason": "Kỹ năng trực tiếp xây dựng ứng dụng web hiện đại."},
        {"course": "cos136",  "importance": "important", "reason": "Giúp tối ưu thiết kế và vận hành cơ sở dữ liệu cho hệ thống lớn."},
        {"course": "toeic",   "importance": "important", "reason": "Chuẩn đầu ra ngoại ngữ bắt buộc và đọc hiểu tài liệu kỹ thuật."},
        {"course": "cmp172",  "importance": "elective", "reason": "Kiến thức bổ trợ giúp hiểu tầng truyền tải khi triển khai ứng dụng."},
        {"course": "cmp174",  "importance": "elective", "reason": "Bổ trợ kiến thức bảo mật cơ bản cho ứng dụng."}
      ]
    }
  ]
}
```
*(Điền đủ 6 mục tiêu: `cnpm`, `httt`, `mang`, `an_ninh_mang`, `backend`, `frontend` theo đúng bảng mục 2.2 và 2.3. Khi `seed.py` nạp, nếu một khóa chưa tồn tại trong bảng `courses` thì bỏ qua khóa đó kèm cảnh báo log — giúp Giai đoạn 1 chạy kiểm thử được ngay trước khi Giai đoạn 2 hoàn tất.)*

### 3.4. Hợp đồng REST API (`backend/app/modules/track/router.py`)

Mọi endpoint đều yêu cầu Bearer JWT (`Depends(get_current_user)`).

#### 1. `GET /tracks`
Trả danh sách 6 mục tiêu và mã mục tiêu người học đang chọn (`active_track_code` có thể `null` nếu chưa chọn).
```json
{
  "active_track_code": "cnpm",
  "tracks": [
    {
      "id": 1,
      "code": "cnpm",
      "title": "Công nghệ phần mềm",
      "kind": "major",
      "description": "Định hướng xây dựng, thiết kế và phát triển hệ thống phần mềm hoàn chỉnh.",
      "core_count": 4,
      "total_courses": 8
    }
  ]
}
```

#### 2. `PUT /tracks/active`
Request: `{"track_code": "backend"}` → Lưu vào `user_tracks`, trả về `TrackMatrixOut` của mục tiêu mới (200 OK; 404 nếu `track_code` không tồn tại).

#### 3. `GET /tracks/matrix?track_code=`
- Nếu không truyền `track_code`: lấy mục tiêu đang chọn trong `user_tracks` (nếu chưa chọn thì mặc định lấy track đầu tiên theo `position`, trả `has_selected_track: false` để UI gợi ý chọn).
- Nếu truyền `track_code` khác với `active_track_code`: trả ma trận **chế độ xem thử (*What-if*)** với `is_preview: true` mà **không** sửa DB.

Response (`TrackMatrixOut`):
```json
{
  "has_selected_track": true,
  "is_preview": false,
  "active_track_code": "cnpm",
  "track": {
    "id": 1,
    "code": "cnpm",
    "title": "Công nghệ phần mềm",
    "kind": "major",
    "description": "..."
  },
  "summary": {
    "total_courses": 8,
    "completed_count": 1,
    "near_count": 2,
    "mid_count": 3,
    "far_count": 2,
    "core_completed": 1,
    "core_total": 4
  },
  "nodes": [
    {
      "course_id": 1,
      "course_code": "sql",
      "subject_code": "COS135",
      "title": "SQL thực chiến với PostgreSQL: Từ cơ bản đến nâng cao",
      "importance": "core",
      "weight": 1.0,
      "vector_similarity": 0.72,
      "effective_importance": 0.916,
      "distance": 0.214,
      "ring": "mid",
      "readiness": "locked",
      "prereq_depth": 1,
      "mastery_ratio": 0.0,
      "completed_lessons": 0,
      "total_lessons": 12,
      "is_background_known": false,
      "missing_prerequisites": [
        {"course_id": 4, "course_code": "cos120", "subject_code": "COS120", "title": "Cấu trúc dữ liệu và giải thuật"}
      ],
      "unlocks": [
        {"course_id": 5, "course_code": "cos136", "subject_code": "COS136", "title": "Phân tích và quản trị cơ sở dữ liệu"}
      ],
      "reason": "Lưu trữ và truy vấn dữ liệu là thành phần không thể thiếu của phần mềm.",
      "angle_deg": 45
    }
  ],
  "edges": [
    {
      "from_course_id": 3,
      "from_subject_code": "CMP1074",
      "to_course_id": 4,
      "to_subject_code": "COS120",
      "satisfied": true
    }
  ]
}
```

#### 4. `PUT /tracks/courses/{course_id}/background`
Request: `{"known": true}` (hoặc `false` để gỡ đánh dấu).
Response: `{"course_id": 3, "known": true}` (FE gọi invalidate `["track-matrix"]` & `["track-advice"]` để bản đồ tự dịch chuyển ngay!).

#### 5. `GET /tracks/advice?track_code=` và `POST /tracks/advice/refresh?track_code=`
- `GET`: luôn trả lời khuyên hợp lệ ngay lập tức: ưu tiên bản AI đã cache khớp `fingerprint` trong `track_advices`; nếu chưa có thì trả bản tổng hợp tức thời `source: "fallback"` sinh từ dữ liệu thật (không bao giờ trống hay chờ lâu).
- `POST /refresh`: gọi local LLM (`get_client()` — mặc định `qwen3:4b-instruct`), hậu kiểm chỉ nhắc đúng `subject_code` / tên môn có thật và không bịa phần trăm; đạt thì lưu `track_advices` với `source: "ai"`, lỗi thì trả `fallback` kèm cờ `ai_error` nhẹ.

Response (`TrackAdviceOut`):
```json
{
  "track_code": "cnpm",
  "source": "fallback",
  "model": null,
  "generated_at": "2026-11-30T08:00:00Z",
  "headline": "Ưu tiên nắm vững COS120 để mở khóa chuỗi CSDL cho hướng Công nghệ phần mềm.",
  "focus_now": [
    {
      "course_id": 4,
      "subject_code": "COS120",
      "title": "Cấu trúc dữ liệu và giải thuật",
      "why": "Môn cốt lõi đã đủ tiên quyết (CMP1074) và mở khóa trực tiếp cho COS135."
    }
  ],
  "warnings": [
    "Khóa COS135 (SQL) hiện có kỹ năng INNER JOIN ở mức Mới làm và tỉ lệ đoán mò cao — nên củng cố trước khi sang COS136."
  ],
  "can_defer": "Các môn ở vòng ngoài như Mạng máy tính (CMP172) và Bảo mật thông tin (CMP174) là phần bổ trợ, bạn chưa cần học gấp ở giai đoạn này."
}
```

---

## 4. Đề cương chi tiết 6 khóa học gọn mới (cho người soạn học liệu)

### 4.1. Quy chuẩn chung cho mỗi khóa mới (để `scripts/seed.py` nạp pass 100%)

Mỗi khóa đặt trong `data/courses/<mã>/` gồm đúng 5 mục (không cần `passages.json` nếu không dùng đoạn văn chung):
- `course.json`: có `code`, `title`, `description`, `status: "published"`, khối `ai` gồm `subject`, `rapid_guess_ms: 3000`, `behavior_thresholds`, `errors` (4–5 mã lỗi tư duy tiếng Việt).
- `skills.json`: **3 kỹ năng** có thứ tự tiên quyết nội bộ (`kỹ năng 1 → kỹ năng 2 → kỹ năng 3`).
- `units.json`: **2 chương**, tổng **3 bài giảng** (`est_minutes`: 15–20 phút/bài, `video: null`).
- `lessons/<mã_bài>.md`: mỗi bài markdown 40–80 dòng (Khái niệm cốt lõi, Ví dụ minh họa dễ hiểu, Lỗi thường gặp & Tóm tắt).
- `questions.json`: **18 câu hỏi trắc nghiệm** (6 câu/kỹ năng: 2 câu gắn `lesson` làm bài tập trong bài + 4 câu để `lesson` trống cho kho luyện tập; đủ 3 độ khó `1`, `2`, `3`; đúng 4 phương án, đúng 1 phương án `correct: true`, mọi phương án có `rationale`, mọi phương án sai có `error_code` tồn tại trong `ai.errors`).

### 4.2. Đề cương cụ thể 6 khóa

| Thư mục (`code`) | Tên khóa học | Chương & 3 Bài giảng (`lessons/`) | 3 Kỹ năng (`prerequisites`) | Mã lỗi gợi ý (`ai.errors`) |
|---|---|---|---|---|
| `cmp1074` | **CMP1074 · Cơ sở lập trình** | **C1: Nền tảng & Điều khiển**<br>• `cmp1074_vars_01`: Biến, kiểu dữ liệu & toán tử<br>• `cmp1074_flow_01`: Rẽ nhánh (`if/else`) & Vòng lặp (`for/while`)<br>**C2: Hàm & Tư duy chia nhỏ**<br>• `cmp1074_func_01`: Hàm, tham số, giá trị trả về & phạm vi biến | 1. `prog_vars` (`[]`)<br>2. `prog_flow` (`[prog_vars]`)<br>3. `prog_func` (`[prog_flow]`) | `type_mismatch`, `off_by_one`, `logic_condition`, `scope_confusion`, `missing_return` |
| `cos120` | **COS120 · Cấu trúc dữ liệu và giải thuật** | **C1: Độ phức tạp & Cấu trúc tuyến tính**<br>• `cos120_big_o_01`: Phân tích độ phức tạp Big-O & Mảng<br>• `cos120_linear_01`: Danh sách liên kết, Stack & Queue<br>**C2: Tìm kiếm, Sắp xếp & Cây**<br>• `cos120_tree_sort_01`: Tìm kiếm nhị phân, Sắp xếp & Cây tìm kiếm nhị phân (BST) | 1. `dsa_complexity` (`[]`)<br>2. `dsa_linear` (`[dsa_complexity]`)<br>3. `dsa_search_tree` (`[dsa_linear]`) | `complexity_misread`, `lifo_fifo_mix`, `pointer_logic`, `binary_search_cond`, `bst_order_error` |
| `cos136` | **COS136 · Phân tích và quản trị cơ sở dữ liệu** | **C1: Thiết kế & Chuẩn hóa CSDL**<br>• `cos136_erd_norm_01`: Mô hình ERD & Các dạng chuẩn (1NF, 2NF, 3NF)<br>**C2: Tối ưu & Quản trị vận hành**<br>• `cos136_index_01`: Chỉ mục (Index) & Kế hoạch thực thi truy vấn<br>• `cos136_tx_backup_01`: Giao dịch ACID, khóa đồng thời & Sao lưu phục hồi | 1. `dba_normalization` (`[]`)<br>2. `dba_indexing` (`[dba_normalization]`)<br>3. `dba_acid_ops` (`[dba_indexing]`) | `norm_form_mix`, `erd_cardinality`, `index_misuse`, `acid_property_mix`, `concurrency_anomaly` |
| `cmp175` | **CMP175 · Lập trình Web** | **C1: Giao diện & Tương tác trình duyệt**<br>• `cmp175_html_css_01`: HTML ngữ nghĩa, Box Model, Flexbox & Responsive<br>• `cmp175_js_dom_01`: JavaScript DOM, Sự kiện & Bất đồng bộ (`fetch`/`async`)<br>**C2: Giao tiếp Client – Server**<br>• `cmp175_http_api_01`: HTTP Request/Response, REST API & Xác thực cơ bản | 1. `web_html_css` (`[]`)<br>2. `web_js_dom` (`[web_html_css]`)<br>3. `web_http_rest` (`[web_js_dom]`) | `css_layout_error`, `dom_event_error`, `async_promise_error`, `http_method_status`, `cors_auth_mix` |
| `cmp172` | **CMP172 · Mạng máy tính** | **C1: Kiến trúc phân tầng & Địa chỉ IP**<br>• `cmp172_osi_tcpip_01`: Mô hình OSI & TCP/IP, đóng gói dữ liệu<br>• `cmp172_ip_subnet_01`: Địa chỉ IPv4, Subnet Mask & Định tuyến cơ bản<br>**C2: Tầng giao vận & Ứng dụng**<br>• `cmp172_tcp_app_01`: So sánh TCP/UDP, bắt tay 3 bước, DNS & HTTP/HTTPS | 1. `net_layers` (`[]`)<br>2. `net_ip_subnet` (`[net_layers]`)<br>3. `net_transport_app` (`[net_ip_subnet]`) | `layer_confusion`, `subnet_calc_error`, `tcp_udp_mix`, `port_protocol_mix`, `dns_http_flow` |
| `cmp174` | **CMP174 · Bảo mật thông tin** | **C1: Nguyên lý CIA & Mật mã học cơ bản**<br>• `cmp174_cia_crypto_01`: Bộ ba CIA, Mã hóa đối xứng/bất đối xứng & Hàm băm (Hash)<br>**C2: Xác thực & Phòng chống tấn công phổ biến**<br>• `cmp174_auth_tls_01`: Xác thực (JWT/Session/MFA) & Giao thức HTTPS/TLS<br>• `cmp174_owasp_01`: Lỗ hổng OWASP phổ biến (SQL Injection, XSS, CSRF) & Phòng tránh | 1. `sec_cia_crypto` (`[]`)<br>2. `sec_auth_tls` (`[sec_cia_crypto]`)<br>3. `sec_web_attacks` (`[sec_auth_tls]`) | `cia_triad_mix`, `hash_vs_encrypt`, `auth_session_flaw`, `sqli_prevention`, `xss_csrf_mix` |

### 4.3. Lệnh tự nghiệm thu cho người soạn học liệu

```bash
cd backend
.venv/bin/python -m scripts.seed
.venv/bin/pytest tests/test_seed.py -q
```
Nếu `seed.py` báo lỗi mã câu/mã lỗi/mã bài nào, sửa đúng theo dòng báo lỗi rồi chạy lại tới khi pass 100%.

---

## 5. Đặc tả giao diện Frontend (`luma` UI)

Giữ đúng bảng màu và phong cách bo góc mềm (`rounded-[22px]`, nền `bg-page` `#f7f6fb`, card trắng, brand `#7561e7`) đã khai báo tại `frontend/src/index.css`:

### 5.1. Quy ước màu sắc trên Bản đồ & Ma trận
- **Đã vững (`completed`):** nền `#E8F4EF`, chữ/viền `text-ok` (`#27836b`), biểu tượng dấu tick.
- **Vòng 1 — Gần nhất (`near`):** nền `bg-brand-soft` (`#f1edff`), viền đậm `border-brand` (`#7561e7`), chữ `text-brand-ink` (`#5b47d6`) — nổi bật nhất trên bản đồ.
- **Vòng 2 — Giữa / Chờ tiên quyết (`mid`):** nền `bg-sky-soft` (`#eaf5fa`), viền đứt nét `border-sky` (`#3f8fb4`), hiện biểu tượng ổ khóa nhỏ nếu `readiness === "locked"`.
- **Vòng 3 — Xa / Bổ trợ (`far`):** nền `bg-page` (`#f7f6fb`), viền `border-line` (`#e7e4ef`), chữ `text-muted` (`#6f6c7c`).
- **Đường nối tiên quyết (SVG edge):** xanh `ok` nét liền khi `satisfied === true`; xám `line`/`faint` nét đứt khi `satisfied === false`.

### 5.2. Bố cục trang `/dinh-huong` (`OrientationPage.tsx`)
1. **Thanh trên cùng:**
   - Tiêu đề *"Định hướng học tập"*, mô tả ngắn.
   - Hai nhóm chip chọn mục tiêu rõ ràng: **Chuyên ngành CNTT** (`CNPM`, `HTTT`, `Mạng máy tính`, `An ninh mạng`) | **Vai trò nghề nghiệp** (`Backend Dev`, `Frontend Dev`).
   - Nếu đang ở chế độ xem thử (`is_preview: true`): hiện banner nhỏ *"Bạn đang xem thử lộ trình [Tên] — tiến độ cũ vẫn được giữ nguyên"* kèm nút **"Đặt làm mục tiêu chính"** và **"Quay lại mục tiêu hiện tại"**.
2. **Thân trang (2 cột trên desktop, xếp dọc trên mobile):**
   - **Cột trái (~65%):**
     - Thanh chuyển chế độ xem: **[Bản đồ Gần – Xa]** | **[Ma trận 2 trục]** + thanh chú thích màu 4 trạng thái.
     - Vùng vẽ `ProximityMap.tsx` (SVG responsive 3 vòng đồng tâm, tâm ghi tên mục tiêu, 8 thẻ môn đặt theo `ring` & `angle_deg`, mũi tên tiên quyết nối giữa các tâm nút; bấm vào nút nào thì viền sáng focus) **hoặc** `PriorityMatrixGrid.tsx` (lưới 3 hàng *Cốt lõi / Quan trọng / Bổ trợ* × 3 cột *Học ngay / Chờ tiên quyết / Đã vững*).
   - **Cột phải (~35%):**
     - **Panel Chi tiết môn đang chọn:**
       - Badge `subject_code` (`COS135`), mức độ quan trọng (`Cốt lõi`/`Quan trọng`/`Bổ trợ`), điểm tương đồng Vector (`72%`), tiến độ nắm vững (`0–100%`).
       - Mục **Lý do trong ngành** (`reason`).
       - Mục **Môn tiên quyết** (bấm vào tên môn tiên quyết để chọn ngay môn đó trên bản đồ) & **Mở khóa cho**.
       - Nếu `readiness === "locked"`: hộp cảnh báo màu cam nhẹ (`bg-[#FCF1EB] text-warn`) khuyên học môn tiên quyết trước + nút đi thẳng sang môn tiên quyết đầu tiên còn thiếu.
       - Nút hành động: **"Vào học môn này"** (chuyển tới `/lo-trinh?course=<course_id>` hoặc `/thu-vien`) + nút bật/tắt **"Đánh dấu đã nắm nền tảng"** (`PUT /tracks/courses/{id}/background`).
     - **Panel Cố vấn AI cho lộ trình ngành:** hiển thị `headline`, danh sách `focus_now`, `warnings`, `can_defer`, badge nguồn (*Tổng hợp nhanh* / *AI qwen3*) và nút **"Phân tích sâu bằng AI"**.
3. **Nối vào `AppLayout.tsx`, `DashboardPage.tsx` & tối ưu `useLearnerOverview.ts`:**
   - Thêm mục **Định hướng** (`/dinh-huong`) vào `NAV` ngay dưới `Dashboard` trong `AppLayout.tsx`.
   - Trên `DashboardPage.tsx`: thêm thẻ tóm tắt mục tiêu đang chọn (vd *"Đang theo: Công nghệ phần mềm · 1/4 môn cốt lõi đã vững"*) và liệt kê 1–2 môn ở **Vòng 1 (Gần nhất)** có nút vào học nhanh.
   - Kiểm tra `useLearnerOverview.ts`: khi số khóa tăng từ 2 lên 8, tối ưu chỉ gọi đầy đủ cho khóa có tiến độ hoặc giới hạn refetch để Dashboard vẫn nhanh.

---

## 6. Phân công 4 gói việc song song (Work Packages) & Lộ trình tới Thứ 3

### 6.1. Bảng phân chia 4 gói việc độc lập (không đụng file nhau)

> **Quy ước Git:** Tạo nhánh tích hợp `feature/v2-tracks` từ `version2`. Mỗi thành viên tạo nhánh con từ `feature/v2-tracks` và merge lại theo thứ tự `WP1 → WP2 & WP3 → WP4`.

| Gói việc | Phụ trách | Danh sách file sở hữu (độc quyền) | Phụ thuộc | Lệnh nghiệm thu |
|---|---|---|---|---|
| **WP1: Backend Core, DB & Engine Ma trận** | Dev Backend | • `backend/app/models/track.py`<br>• `backend/app/models/__init__.py`<br>• `backend/migrations/versions/0005_tracks.py`<br>• `data/tracks/tracks.json`, `prerequisites.json`<br>• `backend/app/modules/track/{__init__,schemas,matrix,service,router}.py`<br>• `backend/app/main.py` (gắn router)<br>• `backend/scripts/seed.py` (nạp `data/tracks/`)<br>• `backend/tests/test_track.py` | Không (làm ngay) | `ruff check . && ruff format --check . && pytest -q` |
| **WP2: Soạn 6 khóa học gọn chuẩn HUTECH** | Content / Dev 2 | • `data/courses/cmp1074/`<br>• `data/courses/cos120/`<br>• `data/courses/cos136/`<br>• `data/courses/cmp175/`<br>• `data/courses/cmp172/`<br>• `data/courses/cmp174/` | Không (làm song song ngay từ đầu) | `python -m scripts.seed && pytest tests/test_seed.py -q` |
| **WP3: Giao diện Ma trận Gần – Xa & UX** | Dev Frontend | • `frontend/src/api/track.ts`<br>• `frontend/src/api/types.ts`<br>• `frontend/src/components/ProximityMap.tsx`<br>• `frontend/src/components/PriorityMatrixGrid.tsx`<br>• `frontend/src/pages/OrientationPage.tsx`<br>• `frontend/src/router.tsx`, `layouts/AppLayout.tsx`<br>• `frontend/src/pages/DashboardPage.tsx`, `hooks/useLearnerOverview.ts` | Có thể dùng JSON mẫu ở Mục 3.4 để làm song song ngay, nối API thật ngay khi WP1 xong | `npm run lint && npm run build` |
| **WP4: Cố vấn AI cấp ngành & Kịch bản Demo** | Dev AI / Lead | • `backend/app/modules/track/advisor.py`<br>• `backend/scripts/demo_accounts.py` (3 tài khoản demo)<br>• Pre-warm cache AI & kiểm thử toàn luồng | Sau WP1 + WP2 | Chạy thử 3 tài khoản demo trên Web, không lỗi console/API |

### 6.2. Tiến độ 5 giai đoạn từ Tối CN (29/11) → Sáng Thứ 3 (01/12)

| Giai đoạn | Thời gian | Nội dung chính | Mốc kiểm tra (Checkpoint) |
|---|---|---|---|
| **GĐ 1** | **Tối CN 29/11** (~3–4h) | Hoàn tất **WP1** (Migration `0005_tracks`, engine Vector + Ma trận + DAG, API `/tracks/*`, `test_track.py`). Khởi động **WP2** & khung UI **WP3** song song. | API `/tracks/matrix` chạy trên Swagger; đổi giữa 6 mục tiêu thấy tọa độ đổi đúng. |
| **GĐ 2** | **Sáng T2 30/11** (~3–4h) | Hoàn tất **WP2** (6 khóa gọn × 3 bài × 18 câu = 108 câu chuẩn hóa). Merge vào `feature/v2-tracks`, chạy `seed.py` nạp đủ **8 khóa + 6 mục tiêu**. | Cả 8 môn xuất hiện trong DB và học/luyện tập thật được. |
| **GĐ 3** | **Chiều T2 30/11** (~4–5h) | Hoàn tất **WP3** (Bản đồ Vòng đồng tâm SVG, Ma trận 2 trục, panel chi tiết môn, cảnh báo tiên quyết mềm, đánh dấu nền tảng, nối Dashboard). | Thao tác mượt trên trình duyệt cho cả 6 mục tiêu và 8 môn. |
| **GĐ 4** | **Tối T2 30/11** (~2–3h) | Hoàn tất **WP4** (`advisor.py` bản tức thời + gọi local LLM có cache, dựng 3 tài khoản demo sẵn dữ liệu). | 3 tài khoản demo hiển thị đầy đủ hành vi/năng lực/ma trận/cố vấn AI. |
| **GĐ 5** | **Sáng T3 01/12** (~1–2h) | Đóng băng code, chạy full `ruff` + `pytest` + `npm run build`, pre-warm cache AI và diễn tập **kịch bản demo 5 phút**. | Sẵn sàng trình bày trước giảng viên. |

### 6.3. Bộ 3 tài khoản Demo & Kịch bản trình bày 5 phút (Thứ 3)

**3 tài khoản dựng sẵn trong `demo_accounts.py`:**
1. **`demo-moi@example.com` (`demo12345`)** — Tân sinh viên chọn **Công nghệ phần mềm**, chưa học gì → `CMP1074` ở Vòng 1, các môn sau bị chặn tiên quyết.
2. **`demo-httt@example.com` (`demo12345`)** — Chọn **Hệ thống thông tin**, đã vững `CMP1074` & `COS120`, đang học thật `COS135 (SQL)` (có sẵn dữ liệu hành vi đoán mò + kỹ năng yếu) → `COS135` ở Vòng 1, Cố vấn AI cảnh báo lỗ hổng trước khi mở `COS136`.
3. **`demo-backend@example.com` (`demo12345`)** — Đã vững `CMP1074`, `COS120`, `COS135 (SQL)`, chọn **Backend Developer** → thấy `CMP175` & `COS136` bật ngay vào Vòng 1, dùng để demo chuyển đổi vai trò (*Backend ↔ Frontend ↔ An ninh mạng*).

**Kịch bản demo 5 phút:**
1. **Phút 1:** Mở `demo-moi` → giải thích 8 môn đúng mã HUTECH trên **Bản đồ Vòng đồng tâm Gần – Xa** + mũi tên tiên quyết; bấm vào `COS135` để minh họa **cảnh báo hỗ trợ mềm** khi thiếu môn nền.
2. **Phút 2:** Bấm đổi thử liên tiếp *CNPM → HTTT → Mạng máy tính → An ninh mạng → Backend → Frontend* (và chuyển sang chế độ **Ma trận 2 trục**) → cho thấy cùng 8 môn nhưng độ gần–xa đảo rõ rệt theo Vector & Trọng số.
3. **Phút 3:** Mở `demo-httt` → thấy `CMP1074`, `COS120` đã xanh mở khóa `COS135 (SQL)` vào Vòng 1; xem **Cố vấn AI** chỉ đúng điểm yếu thật trong `SQL`.
4. **Phút 4:** Từ bản đồ bấm thẳng vào `COS135 (SQL)` → lướt nhanh Bài học, Luyện tập, Hành vi học tập, Đánh giá năng lực và Lộ trình tuần để khẳng định chiều sâu AI lõi.
5. **Phút 5:** Tổng kết kiến trúc 2 tầng và lắng nghe góp ý của giảng viên cho đợt sau (giao diện Giảng viên/Cố vấn học tập, bài kiểm tra đầu vào `placement`, nhập mục tiêu tự do bằng `bge-m3`).

---

## 7. Hạng mục chủ động để sau Thứ 3 (tránh vỡ tiến độ)

1. Giao diện **Giảng viên / Cố vấn học tập** (xem danh sách sinh viên kẹt môn tiên quyết và cờ cảnh báo hành vi).
2. Bài kiểm tra đầu vào tự động (`placement` 5–8 câu/môn) bổ sung cho nút tự đánh dấu nền tảng.
3. Nhập mục tiêu tự do bằng ngôn ngữ tự nhiên dùng model embedding `bge-m3`.
4. Luồng hỗ trợ tức thời trong bài học (`explain`, `tutor` + RAG).
