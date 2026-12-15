# Dữ liệu tư vấn tuyển sinh (mẫu)

Trang công khai `/tuyen-sinh` và API `/admissions` đọc toàn bộ số liệu từ thư mục này. Mọi con số (mã ngành, chỉ tiêu, điểm chuẩn, học phí) là **giả định**, không phải số thật của trường nào; giao diện luôn gắn nhãn "Số liệu mẫu".

- `programs.json`: các ngành (mã mẫu, mô tả, nghề nghiệp, tổ hợp xét tuyển, chỉ tiêu, điểm chuẩn 3 năm theo phương thức `thpt` / `hoc_ba` / `dgnl`). `track` nối ngành với định hướng trong `data/tracks/tracks.json` (vector sở thích 7 chiều).
- `combos.json`: tổ hợp xét tuyển (A00, A01, D01, D07) và môn của từng tổ hợp.
- `rules.json`: điểm ưu tiên khu vực / đối tượng, ngưỡng bắt đầu giảm điểm ưu tiên (22,5), ngưỡng xếp "khả năng" (cao / cân nhắc / thấp), 7 câu trắc nghiệm sở thích theo thứ tự chiều vector.
- `docs/*.md`: tài liệu cho chatbot tuyển sinh tìm và trích nguồn (kho tri thức, nguồn `admission`). Mỗi file bắt đầu bằng `# Tiêu đề`, mỗi mục `##` thành một đoạn.

Thay bằng dữ liệu thật: sửa các file JSON theo đề án tuyển sinh và điểm chuẩn công bố của trường, sửa `docs/` theo thông báo tuyển sinh; code không cần đổi. Backend tự đồng bộ `docs/` vào kho tri thức khi khởi động (hoặc chạy `python -m scripts.build_knowledge`). Học phí dẫn theo `data/advising/finance.json`.
