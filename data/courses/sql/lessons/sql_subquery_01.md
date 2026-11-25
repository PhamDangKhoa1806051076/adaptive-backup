**Truy vấn con (Subquery)** là một câu `SELECT` lồng bên trong dấu ngoặc đơn `(...)` của một câu truy vấn khác. Nhờ subquery, bạn có thể trả lời các câu hỏi cần hai bước tính, như *"nhân viên nào có lương cao hơn mức trung bình toàn công ty?"*.

## 1. Bốn loại Subquery thường gặp

### A. Subquery vô hướng (Scalar Subquery — trả đúng 1 dòng, 1 cột)
Dùng với các toán tử so sánh `=`, `>`, `<`, `>=`, `<=`:
```sql
SELECT name, salary
FROM employees
WHERE salary > (SELECT AVG(salary) FROM employees);
-- AVG(salary) = 15 → lấy Chi (20), Dũng (25), Minh (18)
```
Nếu subquery đặt sau dấu `=` hoặc `>` trả về **nhiều hơn 1 dòng**, PostgreSQL sẽ báo lỗi **`more than one row returned by a subquery used as an expression`**.

### B. Subquery trả danh sách với `IN` / `NOT IN`
```sql
-- Nhân viên thuộc các phòng ban đặt tại Hà Nội (Sales = 10, HR = 30)
SELECT name
FROM staff
WHERE dept_id IN (SELECT dept_id FROM departments WHERE location = 'Hà Nội');
-- Kết quả: An, Bình
```

**Bẫy nguy hiểm nhất của `NOT IN` với `NULL`:**
```sql
-- Phòng ban chưa có nhân viên nào?
SELECT dept_name FROM departments
WHERE dept_id NOT IN (SELECT dept_id FROM staff);
-- KẾT QUẢ RỖNG (0 dòng)!
```
Vì Lan trong bảng `staff` có `dept_id IS NULL`, biểu thức `dept_id NOT IN (10, 20, NULL)` tương đương `dept_id <> 10 AND dept_id <> 20 AND dept_id <> NULL`, luôn ra `UNKNOWN`! Muốn dùng `NOT IN` an toàn, phải lọc `WHERE dept_id IS NOT NULL` bên trong subquery — hoặc tốt hơn nữa, dùng **`NOT EXISTS`**.

### C. Subquery tương quan và `EXISTS` / `NOT EXISTS`
Truy vấn con tương quan (correlated subquery) tham chiếu cột của bảng ngoài, chạy kiểm tra cho từng dòng bảng ngoài:

```sql
-- Phòng ban KHÔNG có nhân viên nào (an toàn với NULL!)
SELECT d.dept_name
FROM departments AS d
WHERE NOT EXISTS (
  SELECT 1 FROM staff AS s WHERE s.dept_id = d.dept_id
);
-- Kết quả: HR, Legal
```

`EXISTS` chỉ kiểm tra subquery có trả về **ít nhất 1 dòng hay không** (`TRUE` / `FALSE`), không quan tâm cột bên trong là `SELECT 1` hay `SELECT *`, và **không bao giờ bị bẫy NULL** như `NOT IN`.

### D. Bảng dẫn xuất trong `FROM` (Derived Table)
Dùng kết quả của một truy vấn làm bảng tạm ngay trong `FROM`:
```sql
SELECT AVG(tong_luong) AS tb_quy_luong_phong
FROM (
  SELECT department, SUM(salary) AS tong_luong
  FROM employees
  GROUP BY department
) AS dept_totals;
```
**Quy tắc PostgreSQL:** bảng dẫn xuất trong `FROM` **bắt buộc phải đặt bí danh** (`AS dept_totals`), nếu không sẽ báo lỗi cú pháp `subquery in FROM must have an alias`.

## 2. Subquery tương quan để so sánh theo từng nhóm

```sql
-- Nhân viên có lương cao hơn mức trung bình CỦA CHÍNH PHÒNG MÌNH
SELECT e1.name, e1.department, e1.salary
FROM employees AS e1
WHERE e1.salary > (
  SELECT AVG(e2.salary)
  FROM employees AS e2
  WHERE e2.department = e1.department
);
```

## 3. Tóm tắt

1. Toán tử `=`, `>`, `<` đòi hỏi subquery trả **tối đa 1 dòng, 1 cột**; nhiều dòng phải dùng `IN`, `ANY`, `ALL` hoặc `EXISTS`.
2. Tránh `NOT IN` khi cột trong subquery có thể chứa `NULL`; ưu tiên **`NOT EXISTS`** hoặc `LEFT JOIN ... IS NULL`.
3. Mọi bảng dẫn xuất đặt trong `FROM (...)` trong PostgreSQL đều **bắt buộc có bí danh**.
