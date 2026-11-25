`INNER JOIN` bỏ đi mọi dòng không tìm thấy cặp khớp. Khi bạn cần **giữ lại cả phòng ban chưa có nhân viên**, **khách hàng chưa từng đặt đơn**, hoặc **nhân viên chưa gắn phòng ban**, hãy dùng các phép **OUTER JOIN** (`LEFT`, `RIGHT`, `FULL`) và **SELF JOIN**.

## 1. Bốn phép JOIN cơ bản so sánh nhanh

| Phép nối | Giữ dòng nào? | Khi không khớp |
|---|---|---|
| `INNER JOIN` | Chỉ dòng khớp ở cả hai bảng | Loại bỏ |
| `LEFT JOIN` (`LEFT OUTER JOIN`) | **Toàn bộ bảng trái** + phần khớp bảng phải | Cột bảng phải điền `NULL` |
| `RIGHT JOIN` (`RIGHT OUTER JOIN`) | **Toàn bộ bảng phải** + phần khớp bảng trái | Cột bảng trái điền `NULL` |
| `FULL OUTER JOIN` | **Toàn bộ cả hai bảng** | Bên thiếu điền `NULL` |

Ví dụ trên bảng `staff` (6 người, Lan có `dept_id = NULL`) và `departments` (4 phòng: Sales, IT, HR, Legal):

```sql
-- Giữ mọi nhân viên, kể cả Lan chưa có phòng ban (6 dòng)
SELECT s.name, d.dept_name
FROM staff AS s
LEFT JOIN departments AS d ON s.dept_id = d.dept_id;
-- Dòng của Lan: name = 'Lan', dept_name = NULL
```

## 2. Mẫu tìm bản ghi "chưa có liên kết" (Anti-Join)

Đây là mẫu truy vấn cực kỳ thông dụng trong thực tế: *tìm phòng ban chưa có nhân viên nào* hoặc *khách hàng chưa từng đặt đơn*.

```sql
SELECT d.dept_name
FROM departments AS d
LEFT JOIN staff AS s ON d.dept_id = s.dept_id
WHERE s.emp_id IS NULL;
-- Kết quả: HR, Legal
```

Cách hoạt động: `LEFT JOIN` giữ đủ 4 phòng ban; phòng chưa có nhân viên sẽ có `s.emp_id` là `NULL`; mệnh đề `WHERE s.emp_id IS NULL` lọc đúng các phòng đó.

## 3. Bẫy kinh điển: đặt điều kiện ở `ON` hay ở `WHERE` trong `LEFT JOIN`?

So sánh hai câu lệnh sau trên bảng `customers` (4 khách) và `orders`:

```sql
-- Cách A: lọc trạng thái 'paid' trong ON (giữ đủ 4 khách hàng!)
SELECT c.full_name, COUNT(o.order_id) AS don_da_tra
FROM customers AS c
LEFT JOIN orders AS o
  ON c.cust_id = o.cust_id AND o.status = 'paid'
GROUP BY c.cust_id, c.full_name;
-- Trang vẫn xuất hiện với don_da_tra = 0

-- Cách B: đặt o.status = 'paid' trong WHERE (vô tình biến thành INNER JOIN!)
SELECT c.full_name, o.order_id
FROM customers AS c
LEFT JOIN orders AS o ON c.cust_id = o.cust_id
WHERE o.status = 'paid';
-- Trang có o.status = NULL → bị WHERE loại mất!
```

**Quy tắc nhớ nhanh:** Với `LEFT JOIN`, nếu muốn lọc **bảng bên phải** mà **vẫn giữ mọi dòng bảng trái**, hãy đặt điều kiện lọc bảng phải ở trong **`ON`**. Đặt điều kiện khác `IS NULL` lên cột bảng phải ở `WHERE` sẽ làm mất các dòng không khớp!

*(Lưu ý thêm khi đếm sau `LEFT JOIN`: dùng `COUNT(o.order_id)` chứ không dùng `COUNT(*)`, vì `COUNT(*)` sẽ đếm cả dòng có `o.order_id IS NULL` thành `1` thay vì `0`!)*

## 4. `SELF JOIN`: nối một bảng với chính nó

Khi bảng có quan hệ phân cấp nội bộ (như `staff.manager_id` trỏ về `staff.emp_id`), ta nối bảng với chính nó bằng **hai bí danh khác nhau**:

```sql
SELECT e.name AS nhan_vien, m.name AS quan_ly
FROM staff AS e
LEFT JOIN staff AS m ON e.manager_id = m.emp_id;
```

- `An` và `Chi` có `manager_id IS NULL` nên `quan_ly = NULL`. Nếu đổi sang `INNER JOIN`, An và Chi sẽ bị loại (chỉ còn 4 nhân viên có cấp trên).

## 5. Tóm tắt

1. Thực tế ưu tiên `LEFT JOIN` (ít dùng `RIGHT JOIN` vì chỉ cần đảo thứ tự hai bảng là thành `LEFT JOIN` dễ đọc hơn).
2. Mẫu **Anti-Join** (`LEFT JOIN ... WHERE b.pk IS NULL`) dùng để tìm dòng không tồn tại liên kết.
3. Trong `LEFT JOIN`, lọc bảng phải ở `ON` mới giữ được các dòng bảng trái; lọc ở `WHERE` sẽ vô tình loại các dòng `NULL`.
4. `SELF JOIN` bắt buộc dùng hai bí danh khác nhau cho cùng một bảng.
