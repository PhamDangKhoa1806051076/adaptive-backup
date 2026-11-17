# Dữ liệu môn TOEIC Part 5–6

Nạp vào database bằng `python -m scripts.seed_toeic` (chạy trong `backend/`). Seed kiểm tra toàn bộ dữ liệu trước khi ghi; gặp lỗi thì dừng và báo mã gây lỗi. Chạy lại nhiều lần không sinh bản ghi trùng.

| File | Nội dung |
|---|---|
| `subject.json` | Môn học |
| `skills.json` | Kỹ năng, tham số BKT (tuỳ chọn), kỹ năng tiên quyết |
| `questions.json` | Câu hỏi và 4 phương án |
| `passages.json` | Đoạn văn Part 6 (tuỳ chọn) |
| `lessons.json` | Thông tin bài giảng (tuỳ chọn; không có file thì bỏ qua bài giảng) |
| `lessons/<code>.md` | Nội dung bài giảng, markdown |

## Kỹ năng tiên quyết

Trong `skills.json`, thêm `"prerequisites": ["mã kỹ năng", ...]` vào kỹ năng cần học sau. Không có khoá này nghĩa là không có tiên quyết. Kỹ năng tiên quyết phải cùng môn, không trỏ về chính nó và không tạo vòng.

## Bài giảng

```json
{
  "code": "pos_noun_01",
  "skill": "pos_noun",
  "position": 1,
  "title": "Danh từ: vị trí trong câu và hậu tố nhận biết",
  "video": null
}
```

- `code`: chữ thường, số, `_`, `-`. Nội dung nằm ở `lessons/<code>.md`, không được trống.
- `position`: thứ tự trong kỹ năng, từ 1, không trùng trong cùng kỹ năng.
- Mỗi kỹ năng phải có ít nhất một bài.
- Bài bị xoá khỏi `lessons.json` sẽ bị tắt (`is_active = false`), không bị xoá.

Bài có video YouTube:

```json
"video": {
  "provider": "youtube",
  "id": "mã 11 ký tự sau ?v= trong link",
  "source": "Tên kênh",
  "duration_sec": 754
}
```

`duration_sec` là thời lượng video tính bằng giây, lấy từ trang video (vd 12:34 là 754). Hệ thống dùng nó để tính "đã xem 80%", nên phải đúng với video thật.

## Nguồn nội dung

- Câu hỏi và đoạn văn Part 6 do nhóm tự soạn theo dạng đề TOEIC, **không chép đề ETS hay sách luyện thi**. Mỗi câu có lý do cho từng phương án và lời giải thích.
- Hiện có 210 câu: 20 câu cho mỗi kỹ năng Part 5 và 30 câu Part 6 (8 đoạn văn). Độ khó 1–3 gắn tay, chưa hiệu chỉnh bằng dữ liệu làm bài.
- Video bài giảng là video YouTube công khai, nhúng bằng trình phát YouTube, không tải về. Mỗi video được kiểm (oEmbed và trang video: tồn tại, cho phép nhúng, lấy đúng thời lượng) ngày 17/11/2026.

| Bài | Video | Kênh |
|---|---|---|
| Danh từ | `WaQQG-f6gzo` | engVid – ENGLISH with James |
| Trạng từ | `VGYmavJYvA4` | engVid – Learn English with Rebecca |
| Thì cơ bản | `aUJO_0phvbw` | engVid – Learn English with Rebecca |
| Câu bị động | `QTQb42w7oig` | engVid – English with Ronnie |
| Liên từ hay giới từ | `UFuxlnUeGmg` | engVid – English with Emma |
| Đại từ | `RoHCUX5P0ow` | engVid – Learn English with Rebecca |
| Mệnh đề quan hệ | `albpopNvK8E` | engVid – Learn English with Rebecca |
| So sánh | `cpQbmdKkNFs` | engVid – Learn English with Rebecca |
| Từ vựng, cụm từ | `lvKA9rH_WlU` | engVid – ENGLISH with James |
| Part 6 | `tJfFUEiBT8w` | IIG Việt Nam |

Thay video: sửa `lessons.json`, mở `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<mã>&format=json` để chắc video còn và nhúng được, lấy thời lượng thật trên trang video.
