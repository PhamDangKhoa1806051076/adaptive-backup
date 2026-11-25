Khi truy vấn phải lồng hai ba lớp `SELECT` trong `FROM`, câu lệnh trở nên rối và khó sửa lỗi. **CTE (Common Table Expression)** — khai báo bằng từ khóa **`WITH`** — giúp bạn đặt tên từng bước trung gian từ trên xuống dưới giống như viết biến tạm trong lập trình.

## 1. Cú pháp cơ bản của CTE

```sql
WITH dept_avg AS (
  SELECT department, AVG(salary) AS avg_sal
  FROM employees
  GROUP BY department
)
SELECT e.name, e.department, e.salary, d.avg_sal
FROM employees AS e
JOIN dept_avg AS d ON e.department = d.department
WHERE e.salary > d.avg_sal;
```

- Từ khóa **`WITH`** đứng đầu câu truy vấn, theo sau là `ten_cte AS (SELECT ...)`.
- Không đặt dấu phẩy `;` giữa CTE và câu `SELECT` chính phía sau.
- CTE chỉ tồn tại trong **phạm vi đúng một câu lệnh SQL đi liền ngay sau nó**; không tạo bảng vật lý lưu lâu dài trong database.

## 2. Xâu chuỗi nhiều CTE liên tiếp

Chỉ viết từ khóa `WITH` **một lần duy nhất**, các CTE ngăn cách nhau bằng **dấu phẩy `,`**. CTE đứng sau có thể truy vấn trực tiếp kết quả của CTE đứng trước:

```sql
WITH paid_orders AS (
  SELECT cust_id, amount
  FROM orders
  WHERE status = 'paid'
),
customer_totals AS (
  SELECT cust_id, SUM(amount) AS total_spent
  FROM paid_orders
  GROUP BY cust_id
)
SELECT c.full_name, t.total_spent
FROM customer_totals AS t
JOIN customers AS c ON c.cust_id = t.cust_id
WHERE t.total_spent >= 700;
-- Kết quả: Minh (800), Phúc (700)
```

## 3. So sánh CTE với Subquery và View

| Đặc điểm | Subquery trong `FROM` | CTE (`WITH`) | `VIEW` |
|---|---|---|---|
| Phạm vi tồn tại | Trong 1 câu lệnh | Trong 1 câu lệnh | Lưu cố định trong database |
| Tái sử dụng nhiều lần trong cùng câu lệnh | Phải lặp lại đoạn code | Gọi lại tên CTE nhiều lần | Gọi ở mọi truy vấn sau |
| Độ dễ đọc khi nhiều bước | Lồng từ trong ra ngoài | Đọc tuần tự từ trên xuống | Tách sẵn thành định nghĩa riêng |

## 4. Lỗi cú pháp hay gặp với CTE

| Viết sai | Vì sao |
|---|---|
| `WITH a AS (...), WITH b AS (...) SELECT ...` | Lặp lại từ khóa `WITH` — chỉ viết `WITH` một lần ở đầu |
| `WITH a AS (...); SELECT * FROM a;` | Dấu `;` kết thúc câu lệnh sớm làm CTE `a` không còn tồn tại ở câu sau |
| `WITH a AS (...)` (không có câu chính) | CTE không đứng một mình được, bắt buộc đi kèm `SELECT`, `INSERT`, `UPDATE` hoặc `DELETE` |
| Đặt dấu phẩy thừa trước `SELECT` chính | Sau CTE cuối cùng **không** có dấu phẩy |

## 5. Giới thiệu ngắn: CTE đệ quy (`WITH RECURSIVE`)

PostgreSQL còn hỗ trợ `WITH RECURSIVE` để duyệt cây dữ liệu phân cấp (như sơ đồ nhân viên → quản lý → giám đốc trên cột `staff.manager_id`) gồm hai nhánh nối bằng `UNION ALL`: nhánh gốc (anchor) và nhánh đệ quy tham chiếu lại chính CTE đó.

## 6. Tóm tắt

1. `WITH ten_cte AS (...) SELECT ...` giúp tách truy vấn phức tạp thành các bước rõ ràng, có thể gọi lại tên CTE nhiều lần trong cùng câu lệnh.
2. Nhiều CTE chỉ dùng một từ khóa `WITH` ở đầu, ngăn cách nhau bằng dấu phẩy `,`.
3. CTE không lưu bảng vào database và hết hiệu lực ngay sau dấu `;`.
