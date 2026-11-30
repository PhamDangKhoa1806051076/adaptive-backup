# Chuẩn bị demo Định hướng đa môn (Tầng 1)

Đặc tả gốc: `docs/tracks_spec.md`. File này ghi cách dựng dữ liệu demo và những chỗ bản cài đặt khác đặc tả.

## Dựng dữ liệu (chạy trong `backend/`)

```bash
.venv/bin/alembic upgrade head              # tới 0005_tracks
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
