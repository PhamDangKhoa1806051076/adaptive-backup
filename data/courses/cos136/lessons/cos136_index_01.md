Bảng nhỏ thì truy vấn nào cũng nhanh. Khi bảng có hàng triệu dòng, **chỉ mục (index)** quyết định truy vấn chạy 1 mili giây hay 10 giây.

## 1. Chỉ mục là gì

Giống **mục lục sách**: thay vì lật từng trang (quét toàn bảng – *Seq Scan*), ta tra mục lục rồi nhảy thẳng tới trang cần (*Index Scan*).

```sql
CREATE INDEX idx_kh_email ON khach_hang(email);
SELECT * FROM khach_hang WHERE email = 'an@x.vn';
```

Chỉ mục mặc định là **B-tree** (cây cân bằng): tìm khoảng **O(log n)** thay vì O(n). Khóa chính và cột UNIQUE tự động có chỉ mục.

## 2. Đánh đổi

| Được | Mất |
|---|---|
| SELECT lọc, nối, sắp xếp nhanh | Tốn thêm dung lượng đĩa |
| | INSERT/UPDATE/DELETE chậm hơn (phải cập nhật chỉ mục) |

Vì vậy chỉ tạo chỉ mục cho cột **hay dùng trong WHERE, JOIN, ORDER BY** và có **độ chọn lọc cao** (lọc ra ít dòng). Cột giới tính chỉ có 2 giá trị thì chỉ mục gần như vô dụng.

## 3. Khi nào chỉ mục không được dùng

| Câu truy vấn | Dùng chỉ mục? |
|---|---|
| `WHERE ho_ten = 'An'` | Có |
| `WHERE ho_ten LIKE 'Nguy%'` | Có (tiền tố cố định) |
| `WHERE ho_ten LIKE '%An'` | **Không** (% ở đầu) |
| `WHERE LOWER(email) = 'a@x.vn'` | **Không** với chỉ mục thường (phải tạo chỉ mục trên biểu thức) |
| `WHERE ngay > '2026-01-01'` | Có (so sánh khoảng) |

## 4. Chỉ mục nhiều cột

```sql
CREATE INDEX idx_sv_lop_ten ON sinh_vien(ma_lop, ho_ten);
```

Dùng tốt khi lọc theo `ma_lop`, hoặc `ma_lop` + `ho_ten`. Chỉ lọc `ho_ten` thì khó dùng – giống tra danh bạ sắp theo họ mà chỉ biết tên.

## 5. Đọc kế hoạch thực thi

```sql
EXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = 42;
```

- `Seq Scan on orders`: quét toàn bảng → cân nhắc tạo chỉ mục.
- `Index Scan using idx_orders_customer`: đã dùng chỉ mục.
- Bộ tối ưu có thể **chủ động bỏ qua** chỉ mục nếu ước tính quét toàn bảng rẻ hơn.

## Lỗi thường gặp

- Tạo chỉ mục cho mọi cột "cho chắc" → ghi dữ liệu chậm.
- Bọc hàm quanh cột trong WHERE rồi thắc mắc vì sao chỉ mục không chạy.
- Nghĩ chỉ mục có thể làm sai kết quả (nó chỉ ảnh hưởng tốc độ).

## Tóm tắt

- Chỉ mục B-tree: tìm O(log n), đổi lại tốn chỗ và chậm ghi.
- Tránh `LIKE '%...'` và hàm bọc cột nếu muốn dùng chỉ mục.
- Chỉ mục ghép dùng theo cột đứng đầu.
- Dùng EXPLAIN để kiểm chứng.
