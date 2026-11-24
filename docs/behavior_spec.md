# Phân tích hành vi học tập: quy ước nghiệp vụ

Mức và cỡ mẫu mặc định ở `backend/app/modules/ai/thresholds.py`; luật ở
`backend/app/modules/ai/behavior.py`. Đổi code thì sửa tài liệu này.

## Vai trò

- **Hồ sơ (`modules/profile`)** đếm và tính mọi con số. Cửa sổ hành vi là 30 ngày; nhịp học là 7 ngày
  lịch theo giờ địa phương.
- **Code ở AI core** so mức tham khảo thành tín hiệu kèm ngữ cảnh, soát lại kết quả của AI.
- **AI** giữ hoặc bác từng tín hiệu, xếp mức độ, nêu nguyên nhân có thể, ảnh hưởng, gợi ý. AI không
  nêu vấn đề ngoài tín hiệu.

Dưới 10 câu trong 30 ngày thì không gọi AI. Đã từng có kết quả thì vẫn hiện bản cũ kèm mốc dữ liệu.

## Các loại và điều kiện

Điều kiện cỡ mẫu không đủ thì không có tín hiệu.

| Loại | Vượt mức khi | Cỡ mẫu | AI được bác khi (phải dẫn chỉ số) |
|---|---|---|---|
| `guessing` | `rapid_guess_rate` ≥ 0,15 | ≥ 10 câu có chọn | Tuần này đã giảm xuống dưới mức; không được bác khi ≥ 0,40 |
| `rushing` | trung vị câu không kèm đoạn văn < 12 giây | ≥ 10 câu như vậy | Tỉ lệ đúng ≥ 0,85 |
| `slow_pace` | trung vị câu không kèm đoạn văn > 40 giây, gợi ý ≥ 0,20, đổi đáp án ≥ 0,30 | ≥ 10 câu | Tỉ lệ đúng ≥ 0,85 và chưa sát thi |
| `abandoning` | bỏ dở 30 ngày ≥ 0,30 hoặc bỏ câu ≥ 0,20 | ≥ 4 phiên đã đóng; ≥ 10 câu | Tuần này đã giảm ở đúng chỉ số đó; không được bác khi bỏ dở ≥ 0,60 |
| `skipping_video` | xem trung bình các bài **đã rời** < 80% | ≥ 1 bài | Tỉ lệ đúng ≥ 0,85 |
| `distracted` | rời tab hoặc treo máy ≥ 0,5 mỗi phiên; rời tab ≥ 1, treo máy ≥ 0,5 mỗi lần mở bài | ≥ 4 phiên; ≥ 4 lần mở bài | Tỉ lệ đúng ≥ 0,85 |
| `cramming` | một ngày ≥ 65% thời gian tuần, học ≤ 2 ngày, và ≥ 3 phiên hoặc ≥ 20 phút | đã học ≥ 7 ngày | Còn ≤ 5 ngày tới kỳ thi |
| `irregular` | học ≤ 2 ngày/tuần (không phải học dồn, không nghỉ hẳn) hoặc học khuya ≥ 0,30 | đã học ≥ 7 ngày; ≥ 10 câu | Vừa quay lại sau đợt nghỉ (ít ngày); tỉ lệ đúng ≥ 0,85 (học khuya) |

- Bài **đã rời**: đã hoàn thành, đã làm bài tập của bài, hoặc không đụng tới từ 2 ngày. Bài đang xem
  dở không tính. Bài đọc không video không bao giờ bị gắn bỏ video. Số lần tua chỉ là ngữ cảnh, vì tua
  lại để xem kỹ là tốt.
- Quá 3 vấn đề: AI chọn 3, còn lại ghi vào `deferred` (để lần sau). Vấn đề nặng không được để lại.
- `inactive` (nghỉ học từ 5 ngày): code tính lúc mở trang, không qua AI. Không báo khi chưa học lần
  nào, đã rời hoặc xong khóa, đã qua ngày thi.

## Kết quả của AI phải qua

1. Đúng mẫu; mọi tín hiệu nằm ở đúng một chỗ.
2. Bằng chứng là chỉ số thật, đúng giá trị, không lặp; bác thì phải dẫn chi tiết giảm nhẹ.
3. Số trong câu chữ phải có trong hồ sơ (cả dạng `62/75`); phần trăm phải thuộc chính tín hiệu đó.
4. Không nhắc buổi học không có dữ liệu, không emoji, không chèn nhãn.

Sai thì cho sửa tối đa 2 lần; vẫn sai thì giữ kết quả cũ.

## Phản hồi của người học

`agree` / `disagree` kèm mã lý do chọn sẵn. AI chỉ đọc mã lý do; ghi chú tự do chỉ để người xem.
Phản hồi không tắt được tín hiệu.

## So tuần này với tuần trước

7 ngày này so với 7 ngày trước đó, mỗi bên ≥ 10 câu (hoặc ≥ 5 phiên). Câu chữ do code viết.

## Nối sang các phần sau

Đánh giá năng lực và lộ trình chưa dùng kết quả này. Dự kiến: đoán mò cao thì hạ độ tin cậy của năng
lực; bỏ dở hoặc vội cuối phiên thì chia phiên ngắn; bỏ video thì xếp xem lại trước khi luyện.
