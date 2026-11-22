# Nền tảng học tập tích hợp AI

Nền tảng học trực tuyến có khóa học, bài giảng, bài tập và bài kiểm tra, lấy một LLM chạy local
làm trung tâm cho ba phần AI: phân tích hành vi học, dự đoán năng lực và cá nhân hóa lộ trình.
Hiện có hai khóa mô phỏng: TOEIC (ngữ pháp Part 5) và SQL cơ bản. Mô hình nội dung dùng chung cho mọi môn.

> Nhánh `version2` đang xây lại theo hướng AI làm chủ đạo. Database đã chuyển sang bản mới
> (26 bảng); backend tạm chỉ còn đăng nhập và đọc nội dung khóa học. Giao diện cũ chưa chạy với
> backend mới, sẽ làm lại.

## Cấu trúc

- `backend/`: FastAPI, SQLAlchemy, Alembic, PostgreSQL. Code xếp theo module trong `app/modules/`, migrations ở `migrations/`, script seed ở `scripts/`, kiểm thử ở `tests/`.
- `frontend/`: React, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, axios (xem thêm `frontend/README.md`).
- `data/courses/`: nội dung khóa học dạng JSON + markdown, mỗi khóa một thư mục (`toeic/`, `sql/`; xem `data/courses/README.md`).
- `notebooks/`: phân tích số liệu thực nghiệm (hiện chưa có notebook, chỉ có `.gitkeep`).
- `docs/`: thiết kế, từ điển dữ liệu, hướng dẫn chạy (hiện chưa có tài liệu, chỉ có `.gitkeep`).
- `.github/workflows/`: pipeline CI GitHub Actions (`ci.yml`).

## Trạng thái

- **Backend**: `/health`, xác thực JWT (`/auth`), đọc nội dung khóa học (`/courses`, `/courses/{id}`, `/lessons/{id}`). Database bản v2: 26 bảng trong 5 nhóm (người dùng, nội dung, kho tri thức, hoạt động, kết quả AI), một migration nền `0001_v2_base`. Script `scripts/seed.py` nạp các khóa trong `data/courses/` và tài khoản mẫu; `scripts/reset_db.py` xoá sạch database rồi tạo lại và nạp.
  - Thu thập hành vi: mục tiêu (`/courses/{id}/goal`), sự kiện và tiến độ bài học (`/lessons/{id}/events`, `/lessons/{id}/progress`), phiên làm bài (`/practice/sessions`: mở phiên, trả lời, ghi thao tác, nộp/bỏ dở; trả lời dưới 3 giây bị đánh dấu đoán mò). Học viên tự được ghi danh khi bắt đầu học một khóa.
  - Hồ sơ người học (`/profile?course_id=`, giảng viên xem qua `/courses/{id}/learners/{user_id}/profile`): số liệu đã tính sẵn để AI đọc ở bước sau. Script `scripts/simulate_learners.py` tạo 9 học viên mẫu với các kiểu học khác nhau.
  - Khung gọi AI (LLM chạy local qua Ollama, mặc định `qwen2.5:7b`): mỗi lần gọi ghi một dòng `ai_runs`, chạy nền trong backend, kết quả được code kiểm lại (đúng mẫu JSON, bằng chứng là chỉ số có thật, không bịa số), sai thì cho AI sửa tối đa 2 lần, vẫn sai thì giữ kết quả cũ. Việc đầu tiên: phân tích hành vi sau mỗi phiên (code so chỉ số với mức tham khảo thành các tín hiệu, AI chọn, xếp mức độ, giải thích và gợi ý) (`/insights/behavior?course_id=`, xin phân tích lại `POST /insights/behavior/refresh`). `AI_PROVIDER=fake` chạy với AI giả khi không có Ollama.
  - Đánh giá năng lực sau mỗi phiên nộp bài: code tính mức tham khảo của từng kỹ năng theo tỉ lệ đúng và một khoảng dự đoán % câu đúng cho phiên tới theo thống kê; AI chọn mức (lệch tối đa một bậc khi có xu hướng), kiểu lỗi chính, khoảng dự đoán nằm trong khoảng của code và giải thích. Khi nộp phiên kế tiếp, kết quả thật được ghi lại để so với dự đoán (`/insights/mastery?course_id=`, `POST /insights/mastery/refresh`).
  - Lộ trình, gia sư sẽ xây ở bước sau.
- **Frontend**: giao diện luma: đăng nhập, tạo tài khoản, dashboard; trang Thư viện và Bài học tạm (Bài học đã ghi hành vi xem video, rời tab, treo màn hình, hoàn thành bài). Trang Hành vi học tập (`/hanh-vi`): nhận xét của AI kèm số liệu dẫn chứng, nút phân tích lại, số liệu hệ thống ghi nhận và các phiên làm bài gần đây. Trang Năng lực (`/nang-luc`): mức từng kỹ năng kèm lý do, dự đoán phiên tới và lịch sử dự đoán so với kết quả thật.
- **CI**: chưa bật.

## Yêu cầu môi trường

- **Python 3.14** (đồng bộ với `.venv` và CI; `backend/pyproject.toml` khai báo tối thiểu `>=3.12`)
- **Node.js 22** và `npm` (đồng bộ với CI; `frontend/README.md` hỗ trợ Node.js `20.19+` hoặc `22.12+`)
- **PostgreSQL** (CI sử dụng `postgres:16`)

## Cách chạy từ đầu

### 1. Tạo database PostgreSQL

Tạo user và 2 database `edu_dev` (cho ứng dụng và migration) và `edu_test` (cho `pytest`, bắt buộc khác `edu_dev`), khớp với cấu hình mẫu trong `backend/.env.example`:

```bash
psql -U postgres -c "CREATE USER edu_app WITH PASSWORD 'change-me';"
psql -U postgres -c "CREATE DATABASE edu_dev OWNER edu_app;"
psql -U postgres -c "CREATE DATABASE edu_test OWNER edu_app;"
```

> Thay `'change-me'` bằng mật khẩu của bạn và cập nhật tương ứng trong `backend/.env` ở bước dưới.

### 2. Chạy Backend

```bash
cd backend
python3.14 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
```

Mở `backend/.env` và cập nhật:
- `DATABASE_URL`: chuỗi kết nối tới `edu_dev` (ví dụ `postgresql+psycopg://edu_app:<mat-khau>@localhost:5432/edu_dev`)
- `TEST_DATABASE_URL`: chuỗi kết nối tới `edu_test` (ví dụ `postgresql+psycopg://edu_app:<mat-khau>@localhost:5432/edu_test`)
- `JWT_SECRET`: chuỗi bí mật tối thiểu 32 ký tự (có thể tạo bằng `python -c "import secrets; print(secrets.token_urlsafe(32))"`)

Sau đó tạo bảng, nạp dữ liệu và khởi động API server:

```bash
alembic upgrade head
python -m scripts.seed
uvicorn app.main:app --reload
```

Database đang chứa dữ liệu của bản cũ (migration cũ) thì xoá sạch và nạp lại bằng một lệnh. Lệnh xoá
mọi bảng của `edu_dev`, kể cả tài khoản, và không hoàn tác được:

```bash
python -m scripts.reset_db --yes
```

Tài khoản mẫu sau khi nạp: giảng viên `giangvien@example.com` / `giangvien123`, học viên
`hocvien@example.com` / `hocvien123` (cả hai đã ghi danh vào mọi khóa).

Tạo học viên mẫu có dữ liệu học 2–3 tuần (đoán mò, hay bỏ dở, sai khái niệm, tiến bộ nhanh…),
mật khẩu `sim12345`; `--dump` ghi hồ sơ từng người ra file JSON để làm bộ ca thử cho AI:

```bash
python -m scripts.simulate_learners --dump ../data/sim_profiles
```

Chấm AI trên 9 học viên mẫu (cần Ollama đang chạy và đã tải model; tắt backend trước khi chấm).
`--task behavior` (mặc định) chấm phân tích hành vi, `--task mastery` chấm đánh giá năng lực.
Bảng kết quả in ra màn hình, bản chi tiết ghi vào `data/ai_eval/`:

```bash
ollama pull qwen2.5:7b
python -m scripts.eval_ai --models qwen2.5:7b qwen2.5:3b
python -m scripts.eval_ai --task mastery --models qwen2.5:7b
```

API mặc định chạy tại `http://localhost:8000` (Swagger UI tại `http://localhost:8000/docs`, kiểm tra trạng thái tại `http://localhost:8000/health`).

### 3. Chạy Frontend

Mở terminal mới tại thư mục gốc repository:

```bash
cd frontend
npm ci
cp .env.example .env
npm run dev
```

Mặc định `frontend/.env.example` trỏ `VITE_API_URL=http://localhost:8000` và dev server chạy tại `http://localhost:5173` (đã nằm trong `CORS_ORIGINS` mặc định của backend).

### 4. Kiểm tra nhanh

**Backend** (trong thư mục `backend/`, đã kích hoạt `.venv` và có PostgreSQL đang chạy với cả `edu_dev` và `edu_test`):

```bash
cd backend
ruff check .
ruff format --check .
pytest -q
```

**Frontend** (trong thư mục `frontend/`):

```bash
cd frontend
npm run lint
npm run build
```
