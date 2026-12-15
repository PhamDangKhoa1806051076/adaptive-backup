# Chuẩn bị demo Định hướng đa môn (Tầng 1)

Đặc tả gốc: `docs/tracks_spec.md`. File này ghi cách dựng dữ liệu demo và những chỗ bản cài đặt khác đặc tả.

## Máy demo: pull về rồi chạy

Máy đã cài sẵn Postgres (có user `edu_app`, database `edu_dev`), Python, Node và Ollama.

```bash
git pull
ollama pull qwen3:4b-instruct                 # nếu máy chưa có model
ollama pull bge-m3                            # vector cho gia sư AI (~1,2 GB)

cd backend
# Windows: .venv\Scripts\activate   ·   Linux/macOS: source .venv/bin/activate
pip install -e .                              # lần đầu hoặc khi pyproject đổi
python -m scripts.demo_prepare                # TẮT backend trước; làm hết mọi bước bên dưới, in thời gian từng việc AI
uvicorn app.main:app                          # mở backend

cd ../frontend
npm ci                                        # lần đầu hoặc khi package-lock đổi
npm run demo                                  # bản build (mượt hơn npm run dev), mở http://localhost:5173
```

`backend/.env` của máy demo chỉ cần (các giá trị khác dùng mặc định trong code):

```
DATABASE_URL=postgresql+psycopg://edu_app:<mật khẩu>@localhost:5432/edu_dev
JWT_SECRET=<chuỗi bất kỳ dài ít nhất 32 ký tự>
AI_PROVIDER=ollama
OLLAMA_URL=http://127.0.0.1:11434
AI_KEEP_ALIVE=2h
```

- `demo_prepare` tạo lại 5 tài khoản với lịch sử học tính tới hôm nay, nên chạy vào ngày demo.
  Máy GPU khoảng 10-20 phút; máy chỉ có CPU hơn 1 tiếng. `--keep` giữ tài khoản cũ, `--no-ai` bỏ phần AI.
- Lớp AI mô phỏng ở frontend mặc định **tắt**; chỉ bật (`VITE_DEMO_MOCK=true` trong `frontend/.env.local`)
  khi máy không chạy được Ollama.
- Card đồ họa 4 GB (vd RTX 3050 Ti): `ollama ps` báo model chỉ nằm một phần trên GPU khi `num_ctx` 8192. Có
  thể thử đặt biến môi trường của Ollama `OLLAMA_FLASH_ATTENTION=1` và `OLLAMA_KV_CACHE_TYPE=q8_0`
  (Windows: `setx` rồi thoát hẳn Ollama ở khay hệ thống và mở lại) để bộ nhớ ngữ cảnh nhỏ đi một nửa;
  chạy lại `ollama ps`, tỉ lệ GPU tăng là nhanh hơn. Không giảm `AI_NUM_CTX` dưới 8192: lượt sửa của
  đánh giá năng lực khóa SQL cần gần 8000 token.
- Khung chat "Hỏi đáp tiếp với Trợ lý AI" ở /dinh-huong và tab "Hỏi gia sư AI" ở trang bài học gọi
  gia sư thật (`/tutor/chat`): trả lời từng chữ, dựa trên đoạn trích bài giảng (bge-m3) và kết quả học
  của tài khoản. `demo_prepare` dựng sẵn kho tri thức; thiếu bge-m3 thì gia sư chỉ tìm theo từ khóa.
  Nhãn "AI · Thử nghiệm" nghĩa là backend đang đặt `AI_PROVIDER=fake`.

## Dựng dữ liệu từng bước (chạy trong `backend/`)

```bash
.venv/bin/alembic upgrade head              # tới 0006_tutor_chat
.venv/bin/python -m scripts.seed            # 8 khóa + 6 mục tiêu + tiên quyết liên môn
.venv/bin/python -m scripts.demo_tracks     # 3 tài khoản demo (mật khẩu demo12345), ~15 giây
.venv/bin/python -m scripts.demo_tracks --ai      # xếp việc AI từng khóa; backend (AI_WORKER bật) xử lý
.venv/bin/python -m scripts.demo_tracks --status  # chờ tới khi hết việc đang chờ
.venv/bin/python -m scripts.demo_tracks --advice  # làm nóng lời khuyên AI cấp ngành (gọi model ngay)
```

- Máy chỉ có CPU: đặt `AI_PROVIDER=fake` trong `backend/.env`, mọi phần AI trả lời giả nhưng đủ luồng.
- Máy chạy model thật: `AI_PROVIDER=ollama`. Bản lời khuyên của AI giả **không** được dùng lại khi đổi
  model (fingerprint gồm tên model), nên phải chạy lại `--advice` trên máy đó.
- Ma trận đọc được ngay sau bước `demo_tracks`, chưa cần AI (mức vững tạm tính theo tỉ lệ đúng).
- `demo-an` / `demo-binh` (TOEIC, `scripts.demo_accounts`) không bị đụng tới.

| Tài khoản | Mục tiêu | Bức tranh |
|---|---|---|
| `demo-moi@example.com` | CNPM | Chưa học gì: CMP1074 ở Vòng 1, môn sau bị khóa |
| `demo-httt@example.com` | HTTT | Đã vững CMP1074, COS120; COS135 (SQL) học dở, đoán mò, yếu INNER JOIN |
| `demo-backend@example.com` | Backend | Đã vững CMP1074, COS120, COS135: CMP175, COS136, CMP172 ở Vòng 1 |

## Khác với đặc tả

- **Khoảng cách**: `m(u, c)` trong công thức mục 2.4 đặc tả không định nghĩa; dùng `m = 1 − mastery_ratio`
  (học dở thì kéo gần tâm).
- **Ngưỡng Vòng 1 (`NEAR_MIN = 0.60`)**: nâng từ 0,55 lên 0,60 để `ENC` (TOEIC, `effective_importance`
  0,546–0,567) nằm nhất quán ở Vòng 2 trên cả 4 chuyên ngành đại học, còn Vòng 1 tập trung đúng các
  môn chuyên môn cốt lõi/quan trọng đã đủ tiên quyết.
- **Góc nút (`angle_deg`)**: cố định theo đồ thị tiên quyết, không phụ thuộc mục tiêu. Đổi mục tiêu thì môn
  chỉ trượt gần / xa tâm; môn gốc lớn nhất (CMP1074) ở đỉnh, các chuỗi tiên quyết nằm cạnh nhau.
- **Mức vững tạm tính** khi chưa có đánh giá AI: tỉ lệ đúng (không tính câu đoán mò), nhân 0,7 nếu dưới 10
  câu, nhân tỉ lệ kỹ năng đã làm trên tổng kỹ năng.
- **`POST /tracks/advice/refresh`** trả `202 {queued, reason}` và chạy nền (máy CPU mất vài phút một lần
  gọi), `GET /tracks/advice` có thêm `ai_pending`. Lời khuyên AI chỉ được lưu khi qua hậu kiểm.
- **Nút "Vào học môn này"** đi tới `/thu-vien?khoa=<id>` (Thư viện đưa khóa đó lên đầu); trang trong khóa
  dùng tham số `?khoa=`, không phải `?course=`.
- **Cảnh báo của cố vấn** chỉ lấy từ các môn đang học dở (chưa vững).
- Tài khoản demo nằm ở `scripts/demo_tracks.py` (riêng với `scripts/demo_accounts.py`).
