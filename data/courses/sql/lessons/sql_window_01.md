`GROUP BY` gom nhiều dòng thành **một dòng duy nhất cho mỗi nhóm**, làm mất đi chi tiết từng nhân viên hay từng đơn hàng. **Hàm cửa sổ (Window Functions)** cho phép bạn xếp hạng, tính tổng tích lũy hoặc so sánh với dòng trước/sau **mà vẫn giữ nguyên mọi dòng gốc**.

## 1. Cú pháp tổng quát với mệnh đề `OVER(...)`

```sql
<tên_hàm>() OVER (
  PARTITION BY <cột_chia_nhóm>
  ORDER BY <cột_sắp_xếp>
)
```

- **`OVER()`** rỗng: coi toàn bộ kết quả truy vấn là một cửa sổ duy nhất.
- **`PARTITION BY`**: chia dữ liệu thành các phân vùng độc lập (tương tự `GROUP BY`, nhưng **không gom dòng**).
- **`ORDER BY`** bên trong `OVER(...)`: xác định thứ tự xếp hạng hoặc chiều cộng dồn trong từng phân vùng.

## 2. Nhóm hàm xếp hạng: `ROW_NUMBER`, `RANK`, `DENSE_RANK`

Xét phòng IT trong bảng `staff` có 3 nhân viên với lương: **Chi (28)**, **Dũng (22)**, **Hà (22)** (Dũng và Hà bằng lương nhau):

```sql
SELECT name, salary,
       ROW_NUMBER() OVER (ORDER BY salary DESC, emp_id ASC) AS rn,
       RANK()       OVER (ORDER BY salary DESC) AS rnk,
       DENSE_RANK() OVER (ORDER BY salary DESC) AS drnk
FROM staff
WHERE dept_id = 20;
```

| name | salary | `ROW_NUMBER()` | `RANK()` | `DENSE_RANK()` |
|---|---|---|---|---|
| Chi | 28 | 1 | 1 | 1 |
| Dũng | 22 | 2 | 2 | 2 |
| Hà | 22 | 3 | 2 | 2 |
| *(nếu có người tiếp theo lương 18)* | 18 | 4 | **4** *(nhảy qua 3)* | **3** *(không nhảy)* |

- **`ROW_NUMBER()`**: luôn đánh số liên tiếp `1, 2, 3, 4` dù giá trị bằng nhau.
- **`RANK()`**: bằng nhau cùng hạng, **nhảy bậc** ở hạng kế tiếp (`1, 2, 2, 4`).
- **`DENSE_RANK()`**: bằng nhau cùng hạng, **không nhảy bậc** (`1, 2, 2, 3`).

## 3. Hàm tổng hợp cửa sổ và Tổng tích lũy (Running Total)

```sql
-- Hiện lương từng người kèm lương trung bình của chính phòng ban đó (giữ nguyên 6 dòng!)
SELECT name, dept_id, salary,
       AVG(salary) OVER (PARTITION BY dept_id) AS dept_avg
FROM staff;

-- Tổng doanh thu tích lũy theo ngày cho từng khách hàng (bảng orders)
SELECT order_id, cust_id, order_date, amount,
       SUM(amount) OVER (PARTITION BY cust_id ORDER BY order_date) AS running_total
FROM orders
WHERE status = 'paid';
```

Khi có `ORDER BY` trong `SUM(...) OVER (...)`, PostgreSQL tự động tính **cộng dồn từ đầu phân vùng tới dòng hiện tại** (mặc định `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`). Không có `ORDER BY` thì cộng toàn bộ phân vùng.

## 4. Hàm dịch chuyển: `LAG()` và `LEAD()`

Dùng để lấy giá trị của **dòng trước đó** (`LAG`) hoặc **dòng kế tiếp** (`LEAD`) trong cùng phân vùng — cực kỳ hữu ích khi tính mức chênh lệch giữa hai đơn hàng liên tiếp hay tăng trưởng theo tháng:

```sql
SELECT order_id, cust_id, order_date, amount,
       LAG(amount) OVER (PARTITION BY cust_id ORDER BY order_date) AS prev_amount
FROM orders;
-- Đơn đầu tiên của mỗi khách hàng có prev_amount = NULL
-- Có thể đặt giá trị mặc định: LAG(amount, 1, 0) OVER (...)
```

## 5. Mẫu Top-N mỗi nhóm và quy tắc không dùng Window Function trong `WHERE`

Hàm cửa sổ được tính **sau `WHERE`, `GROUP BY`, `HAVING`** (ngay tại bước `SELECT`). Vì vậy **không thể viết `WHERE ROW_NUMBER() OVER (...) = 1`** — sẽ báo lỗi! Muốn lọc theo kết quả hàm cửa sổ, hãy bọc trong **CTE**:

```sql
WITH ranked AS (
  SELECT name, department, salary,
         ROW_NUMBER() OVER (PARTITION BY department ORDER BY salary DESC) AS rn
  FROM employees
)
SELECT name, department, salary
FROM ranked
WHERE rn <= 2;
```

## 6. Tóm tắt

1. Hàm cửa sổ luôn có `OVER(...)` và **giữ nguyên số dòng** (khác với `GROUP BY`).
2. Phân biệt rõ: `ROW_NUMBER` (1, 2, 3, 4), `RANK` (1, 2, 2, 4), `DENSE_RANK` (1, 2, 2, 3).
3. `LAG` nhìn về dòng trước, `LEAD` nhìn sang dòng sau; dòng đầu/cuối phân vùng mặc định trả `NULL`.
4. Muốn lọc kết quả hàm cửa sổ (như Top-N mỗi nhóm), bắt buộc bọc trong **CTE** hoặc subquery rồi lọc ở câu ngoài.
