# Dữ liệu tư vấn học vụ (mẫu)

- `rules.json`: thang điểm, ngưỡng cảnh báo học tập, xếp loại, chính sách học lại. Code đọc các con số từ đây, trường khác chỉ cần sửa file này.
- `finance.json`: học phí MẪU (đơn giá tín chỉ, hệ số học lại/cải thiện, số tín chỉ tối thiểu/tối đa mỗi kỳ, điều kiện học bổng khuyến khích, hạn đóng học phí). Thay bằng thông báo học phí của trường.
- `curriculum.json`: chương trình đào tạo mẫu (mã môn, tín chỉ, học kỳ gợi ý, tiên quyết, khóa ôn tương ứng trong hệ thống qua `course`).
- `docs/*.md`: tài liệu quy chế cho cố vấn AI tìm và trích nguồn (kho tri thức, nguồn `regulation`). Mỗi file bắt đầu bằng `# Tiêu đề`, mỗi mục `##` thành một đoạn.

Tất cả là dữ liệu MẪU theo khung Thông tư 08/2021/TT-BGDĐT. Trước khi dùng thật cần thay bằng quy chế và chương trình đào tạo của trường. Backend tự đồng bộ lại `docs/` vào kho tri thức khi khởi động (hoặc chạy `python -m scripts.build_knowledge`).
