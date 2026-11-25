Tất cả bài trước chỉ **đọc** dữ liệu (`SELECT`). Nhóm lệnh **DML (Data Manipulation Language)** gồm `INSERT`, `UPDATE`, `DELETE` làm thay đổi dữ liệu thật trong bảng — kết hợp với **Transaction (Giao dịch)** để bảo vệ dữ liệu khỏi sửa nhầm hoặc lỗi giữa chừng.

## 1. Thêm dữ liệu: `INSERT INTO`

```sql
-- Thêm một dòng (luôn liệt kê rõ danh sách cột)
INSERT INTO departments (dept_id, dept_name, location, budget)
VALUES (50, 'Marketing', 'Hà Nội', 180);

-- Thêm nhiều dòng trong một lệnh
INSERT INTO departments (dept_id, dept_name, location, budget)
VALUES
  (50, 'Marketing', 'Hà Nội', 180),
  (60, 'Support', 'TP.HCM', 90);
```

- Cột không liệt kê sẽ nhận giá trị **`DEFAULT`** (nếu có khai báo) hoặc **`NULL`** (nếu cột cho phép NULL; nếu cột có `NOT NULL` và không có `DEFAULT` thì báo lỗi).
- Có thể chèn kết quả của một truy vấn khác: `INSERT INTO archive_orders (...) SELECT ... FROM orders WHERE ...;`.

## 2. Cập nhật dữ liệu: `UPDATE`

```sql
UPDATE employees
SET salary = salary + 2, bonus = 3
WHERE id = 5;
```

**Cảnh báo quan trọng nhất trong SQL:** Nếu **quên mệnh đề `WHERE`**, lệnh `UPDATE` sẽ **cập nhật toàn bộ các dòng trong bảng**!

```sql
UPDATE employees SET salary = 10;   -- NGUY HIỂM: mọi nhân viên đều bị đổi lương thành 10!
```

*Thói quen an toàn:* luôn chạy thử `SELECT * FROM ... WHERE ...` với đúng điều kiện `WHERE` trước khi chạy `UPDATE` hoặc `DELETE`.

## 3. Xóa dữ liệu: `DELETE` và phân biệt với `TRUNCATE`

```sql
DELETE FROM orders
WHERE status = 'cancelled';
```

- Quên `WHERE` ở `DELETE FROM orders;` sẽ xóa sạch **mọi dòng** trong bảng (nhưng giữ lại cấu trúc bảng).

| So sánh | `DELETE FROM bảng` | `TRUNCATE TABLE bảng` | `DROP TABLE bảng` |
|---|---|---|---|
| Lọc từng dòng bằng `WHERE` | **Có** | Không (xóa sạch toàn bảng) | Không |
| Cấu trúc bảng sau lệnh | Còn nguyên | Còn nguyên | **Xóa luôn bảng** |
| Tốc độ khi bảng rất lớn | Chậm hơn (xóa từng dòng) | Rất nhanh | Rất nhanh |
| Hoàn tác bằng `ROLLBACK` (PostgreSQL) | Có | Có (trong transaction) | Có (trong transaction) |

## 4. Mệnh đề `RETURNING` của PostgreSQL

PostgreSQL cho phép trả về ngay các dòng vừa chèn, vừa sửa hoặc vừa xóa mà không cần chạy thêm một lệnh `SELECT`:

```sql
INSERT INTO customers (full_name, tier, city)
VALUES ('Quân', 'Silver', 'Hà Nội')
RETURNING cust_id, full_name;
```

## 5. Giao dịch (Transaction): `BEGIN`, `COMMIT`, `ROLLBACK`

Giao dịch gom nhiều câu lệnh thành **một đơn vị nguyên tử (all-or-nothing)**: hoặc thành công tất cả, hoặc hủy bỏ tất cả (ví dụ chuyển tiền giữa hai tài khoản: trừ tài khoản A và cộng tài khoản B).

```sql
BEGIN;
UPDATE accounts SET balance = balance - 500 WHERE id = 1;
UPDATE accounts SET balance = balance + 500 WHERE id = 2;
COMMIT;      -- Xác nhận lưu vĩnh viễn cả hai thay đổi
```

- Nếu phát hiện lỗi hoặc sửa nhầm trước khi `COMMIT`, chạy **`ROLLBACK;`** để hoàn tác mọi thay đổi về đúng trạng thái trước `BEGIN;`.
- Một khi đã **`COMMIT;`**, dữ liệu đã ghi vĩnh viễn — `ROLLBACK` sau đó không còn tác dụng.

## 6. Tóm tắt

1. `INSERT` luôn nên chỉ rõ tên cột; `UPDATE` và `DELETE` luôn kiểm tra kỹ điều kiện `WHERE`.
2. `DELETE` xóa dòng theo điều kiện, `TRUNCATE` làm rỗng toàn bảng, `DROP TABLE` xóa hẳn cấu trúc lẫn dữ liệu bảng.
3. Dùng `BEGIN ... COMMIT` (và `ROLLBACK` khi gặp lỗi) để bảo đảm tính toàn vẹn khi thay đổi nhiều bước liên quan nhau.
