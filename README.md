# Nền tảng học tập tích hợp AI

Nền tảng học trực tuyến có khóa học, bài giảng video, bài tập và bài kiểm tra, với ba phần AI:
phân tích hành vi học, dự đoán năng lực (BKT) và cá nhân hóa lộ trình.
Khóa đầu tiên: TOEIC Reading Part 5–6. Mô hình nội dung dùng chung cho mọi môn.

## Cấu trúc

- `backend/`: FastAPI, SQLAlchemy, Alembic, PostgreSQL. Code xếp theo module trong `app/modules/`.
- `frontend/`: React, TypeScript, Vite.
- `data/courses/`: nội dung khóa học dạng JSON, mỗi khóa một thư mục.
- `data/model/`: tham số mô hình do notebook sinh ra.
- `notebooks/`: xử lý EdNet, ước lượng và so sánh mô hình, mô phỏng lộ trình.
- `docs/`: thiết kế, từ điển dữ liệu, hướng dẫn chạy.

## Trạng thái

Mới khởi tạo cấu trúc, chưa có code chạy được.
