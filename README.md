# Nền tảng học tập tích hợp AI

Nền tảng học trực tuyến có khóa học, bài giảng video, bài tập và bài kiểm tra, với ba phần AI:
phân tích hành vi học, dự đoán năng lực (BKT) và cá nhân hóa lộ trình.
Khóa đầu tiên: TOEIC Reading Part 5–6. Mô hình nội dung dùng chung cho mọi môn.

## Cấu trúc

- `backend/`: FastAPI, SQLAlchemy, Alembic, PostgreSQL. Code xếp theo module trong `app/modules/`, migrations ở `migrations/`, script seed ở `scripts/`, kiểm thử ở `tests/`.
- `frontend/`: React, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, axios (xem thêm `frontend/README.md`).
- `data/courses/`: nội dung khóa học dạng JSON, mỗi khóa một thư mục (hiện có dữ liệu `toeic-p56/`).
- `data/model/`: tham số mô hình do notebook sinh ra (hiện chưa có dữ liệu, chỉ có `.gitkeep`).
- `notebooks/`: xử lý EdNet, ước lượng và so sánh mô hình, mô phỏng lộ trình (hiện chưa có notebook, chỉ có `.gitkeep`).
- `docs/`: thiết kế, từ điển dữ liệu, hướng dẫn chạy (hiện chưa có tài liệu, chỉ có `.gitkeep`).
- `.github/workflows/`: pipeline CI GitHub Actions (`ci.yml`).

## Trạng thái

- **Backend**: đã có các module/endpoint `/health`, xác thực JWT (`/auth`), nội dung học (`/subjects`), bài giảng & tiến độ học (`/subjects/{id}/lessons`, `/lessons`, cài đặt trong `app/modules/lessons/`), luyện tập (`/practice`, hai chế độ: `practice` người học tự chọn kỹ năng, `adaptive` hệ thống tự chọn câu theo lộ trình), theo dõi làm chủ kỹ năng BKT (`/mastery`, cài đặt trong `app/modules/bkt/`), lộ trình học cá nhân hóa (`/recommendations`: gợi ý việc nên học tiếp, lịch ôn ngắt quãng, chọn câu cho phiên thích ứng; cài đặt trong `app/modules/path/`), phân tích hành vi & dự báo chuyên sâu (`/analytics`: chỉ số hành vi, cảnh báo bất thường, phân nhóm người học, đường cong BKT; cài đặt trong `app/modules/analytics/`), Alembic migrations (`migrations/`), script seed TOEIC Part 5–6 (`scripts/seed_toeic.py`), và bộ kiểm thử `pytest`.
- **Frontend**: đã có giao diện xác thực (đăng nhập, đăng ký), tổng quan học tập và gợi ý bước tiếp theo, khóa học kèm bản đồ lộ trình 3 chặng (`LearningPathMap`) và trình học bài giảng 2 cột (`LessonDetail` kèm video YouTube và kiểm tra nhanh), phòng luyện tập (`/practice`), tiến độ năng lực & phân tích hành vi (`/mastery`).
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

Sau đó chạy migration, nạp dữ liệu TOEIC Part 5–6 và khởi động API server:

```bash
alembic upgrade head
python -m scripts.seed_toeic
uvicorn app.main:app --reload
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
