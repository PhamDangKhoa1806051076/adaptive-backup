Trong khi `JOIN` ghép dữ liệu **theo chiều ngang** (thêm cột từ bảng khác), các toán tử tập hợp (`UNION`, `UNION ALL`, `INTERSECT`, `EXCEPT`) gộp kết quả của nhiều câu `SELECT` **theo chiều dọc** (nối thêm dòng).

## 1. Bốn toán tử tập hợp chuẩn trong PostgreSQL

Giả sử tập **A** là thành phố có trụ sở phòng ban (`departments.location`: `{Hà Nội, TP.HCM, Hà Nội, Đà Nẵng}`) và tập **B** là thành phố của khách hàng (`customers.city`: `{Hà Nội, TP.HCM, Đà Nẵng, Hà Nội}`).

| Toán tử | Ý nghĩa tập hợp | Xử lý dòng trùng |
|---|---|---|
| `UNION` | Hợp (A ∪ B): có ở A **hoặc** B | **Loại bỏ** dòng trùng |
| `UNION ALL` | Hợp giữ nguyên mọi dòng | **Giữ nguyên** mọi dòng trùng (nhanh hơn) |
| `INTERSECT` | Giao (A ∩ B): có ở **cả A lẫn B** | Loại bỏ dòng trùng (dùng `INTERSECT ALL` để giữ) |
| `EXCEPT` | Hiệu (A \ B): có ở **A nhưng không có ở B** | Loại bỏ dòng trùng (thứ tự A và B rất quan trọng!) |

## 2. Quy tắc bắt buộc để gộp tập hợp

Hai câu `SELECT` nối với nhau bằng toán tử tập hợp phải thỏa **hai điều kiện cứng**:
1. **Cùng số lượng cột.**
2. **Kiểu dữ liệu của từng cột theo đúng vị trí phải tương thích** (vd: cột 1 cùng là chuỗi, cột 2 cùng là số). Tên cột không bắt buộc giống nhau — kết quả sẽ lấy **tên cột của câu `SELECT` đầu tiên**.

```sql
-- Hợp lệ: cùng 1 cột kiểu chuỗi; cột kết quả mang tên 'city'
SELECT location AS city FROM departments
UNION
SELECT city FROM customers
ORDER BY city;
```

## 3. `UNION` hay `UNION ALL`?

```sql
-- Danh sách tổng hợp tất cả thành phố từ 2 bảng (loại trùng → 3 dòng)
SELECT location FROM departments
UNION
SELECT city FROM customers;

-- Gộp toàn bộ không lọc trùng (4 + 4 = 8 dòng)
SELECT location FROM departments
UNION ALL
SELECT city FROM customers;
```

- **`UNION`** phải sắp xếp hoặc băm (hash) toàn bộ kết quả để khử trùng nên tốn chi phí hơn.
- Khi bạn biết chắc hai tập không thể trùng (ví dụ thêm một cột nhãn nguồn `'staff'` vs `'customer'`), hoặc bạn muốn giữ đủ mọi dòng để đếm/tính tổng, hãy luôn dùng **`UNION ALL`**.

## 4. `INTERSECT` và `EXCEPT` (nhạy cảm với thứ tự)

```sql
-- Khách hàng vừa từng có đơn 'paid' vừa từng có đơn 'cancelled'
SELECT cust_id FROM orders WHERE status = 'paid'
INTERSECT
SELECT cust_id FROM orders WHERE status = 'cancelled';
-- Kết quả: cust_id = 2 (Nga)

-- Khách hàng có trong bảng customers nhưng CHƯA từng đặt đơn nào
SELECT cust_id FROM customers
EXCEPT
SELECT cust_id FROM orders;
-- Kết quả: cust_id = 4 (Trang)
```

Lưu ý: `A EXCEPT B` khác hoàn toàn `B EXCEPT A`. (Trong Oracle toán tử này tên là `MINUS`, còn chuẩn SQL và PostgreSQL dùng **`EXCEPT`**.)

## 5. Vị trí của `ORDER BY` và `LIMIT`

`ORDER BY` và `LIMIT` áp dụng cho **toàn bộ kết quả sau khi gộp**, nên đặt ở **cuối cùng** (không đặt giữa hai câu `SELECT` trừ khi bọc ngoặc):

```sql
SELECT name, salary FROM staff WHERE dept_id = 10
UNION ALL
SELECT name, salary FROM staff WHERE dept_id = 20
ORDER BY salary DESC
LIMIT 3;
```

## 6. Tóm tắt

1. Toán tử tập hợp gộp dòng **theo chiều dọc**; hai câu `SELECT` phải cùng số cột và kiểu dữ liệu tương thích theo vị trí.
2. Dùng **`UNION ALL`** khi không cần khử trùng để tăng hiệu năng và tránh mất dòng hợp lệ.
3. `EXCEPT` phụ thuộc thứ tự (`A EXCEPT B` ≠ `B EXCEPT A`); `ORDER BY` / `LIMIT` đặt ở cuối cùng.
