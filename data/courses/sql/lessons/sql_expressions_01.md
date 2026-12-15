Ngoài việc lọc và chọn nguyên giá trị cột, SQL cho phép **biến đổi chuỗi, trích xuất ngày tháng, thay thế NULL và phân loại dữ liệu theo điều kiện** ngay trong câu truy vấn `SELECT`.

## 1. Xử lý giá trị NULL: `COALESCE` và `NULLIF`

Mọi phép toán số học với `NULL` đều cho kết quả `NULL`: ví dụ trên bảng `employees`, `salary + bonus` của Chi (`20 + NULL`) sẽ ra `NULL`, không phải `20`.

- **`COALESCE(a, b, ...)`**: trả về giá trị **khác NULL đầu tiên** từ trái sang phải.
  ```sql
  SELECT name, salary + COALESCE(bonus, 0) AS thu_nhap
  FROM employees;
  -- Chi: 20 + 0 = 20; Dũng: 25 + 5 = 30
  ```
- **`NULLIF(a, b)`**: trả về `NULL` nếu `a = b`, ngược lại trả về `a`. Rất hay dùng để **tránh lỗi chia cho 0**:
  ```sql
  SELECT total_sales / NULLIF(order_count, 0) AS avg_order
  FROM daily_stats;
  ```

## 2. Biểu thức điều kiện: `CASE WHEN`

`CASE WHEN` hoạt động như câu lệnh `if / else if / else` trong lập trình, dùng để gắn nhãn hoặc tính toán theo từng trường hợp.

```sql
SELECT name, salary,
       CASE
         WHEN salary >= 20 THEN 'Cao'
         WHEN salary >= 12 THEN 'Trung bình'
         ELSE 'Cơ bản'
       END AS muc_luong
FROM employees;
```

**Ba quy tắc cần nhớ:**
1. **Dừng ở nhánh đúng đầu tiên:** Dũng có `salary = 25` thỏa cả `>= 20` và `>= 12`, nhưng nhận `'Cao'` vì nhánh trên được xét trước.
2. **Thiếu `ELSE` → trả về `NULL`** cho những dòng không khớp nhánh `WHEN` nào.
3. **Luôn kết thúc bằng từ khóa `END`** (có thể đặt bí danh `END AS ...`).

Có thể đặt `CASE WHEN` bên trong hàm tổng hợp để đếm/tính tổng có điều kiện:
```sql
SELECT
  SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END) AS doanh_thu_da_tra
FROM orders;
```

## 3. Hàm xử lý chuỗi thường gặp (PostgreSQL)

| Hàm / Toán tử | Công dụng | Ví dụ | Kết quả |
|---|---|---|---|
| `UPPER(s)` / `LOWER(s)` | Đổi chữ hoa / chữ thường | `LOWER('Sales')` | `'sales'` |
| `LENGTH(s)` | Đếm số ký tự | `LENGTH('An')` | `2` |
| `TRIM(s)` | Cắt khoảng trắng đầu và cuối | `TRIM('  IT  ')` | `'IT'` |
| `SUBSTRING(s FROM p FOR n)` | Cắt chuỗi con (bắt đầu từ vị trí 1) | `SUBSTRING('PostgreSQL' FROM 1 FOR 4)` | `'Post'` |
| `CONCAT(a, b, ...)` | Nối chuỗi (tự bỏ qua NULL như chuỗi rỗng) | `CONCAT('An', ' - ', NULL)` | `'An - '` |
| `a \|\| b` | Nối chuỗi chuẩn SQL (có NULL sẽ ra NULL) | `'An' \|\| NULL` | `NULL` |
| `REPLACE(s, old, new)` | Thay thế chuỗi con | `REPLACE('2025-01', '-', '/')` | `'2025/01'` |

## 4. Hàm ngày tháng và ép kiểu (`CAST` / `::`)

```sql
-- Lấy năm và tháng từ ngày
SELECT name, EXTRACT(YEAR FROM hire_date) AS nam_vao_lam
FROM employees;

-- Quy ngày về đầu tháng để gộp nhóm theo tháng
SELECT DATE_TRUNC('month', order_date) AS thang, SUM(amount)
FROM orders
GROUP BY 1;

-- Ép kiểu dữ liệu (hai cách tương đương trong PostgreSQL)
SELECT CAST('42' AS INTEGER), '42'::INTEGER, ROUND(AVG(salary), 1) FROM employees;
```

**Lưu ý chia số nguyên trong PostgreSQL:** `5 / 2` trả về **`2`** (chia nguyên), muốn ra `2.5` phải ép ít nhất một vế sang số thực: `5::NUMERIC / 2` hoặc `5.0 / 2`.

## 5. Tóm tắt

1. Dùng `COALESCE(col, 0)` để tính toán an toàn khi cột có `NULL`; dùng `NULLIF(x, 0)` tránh lỗi chia cho 0.
2. `CASE WHEN ... THEN ... ELSE ... END` dừng ở nhánh đúng đầu tiên và trả `NULL` nếu không có `ELSE`.
3. `CONCAT` bỏ qua `NULL`, còn toán tử `||` trả `NULL` nếu có vế `NULL`.
4. Trong PostgreSQL, chia hai số nguyên sẽ cắt phần thập phân; hãy ép kiểu bằng `CAST(... AS NUMERIC)` hoặc `::NUMERIC`.
