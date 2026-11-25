Trong cơ sở dữ liệu quan hệ, dữ liệu được tách thành nhiều bảng để tránh lặp lại và dễ cập nhật (ví dụ: thông tin phòng ban ở bảng `departments`, thông tin nhân sự ở bảng `staff`, dự án ở bảng `projects`). **INNER JOIN** ghép các dòng liên quan từ nhiều bảng lại thành một kết quả duy nhất dựa trên khóa nối.

## 1. Khóa chính, khóa ngoại và bộ bảng mẫu

- **Khóa chính (Primary Key):** định danh duy nhất mỗi dòng trong bảng (vd `departments.dept_id`, `staff.emp_id`).
- **Khóa ngoại (Foreign Key):** cột ở bảng này tham chiếu tới khóa chính của bảng kia (vd `staff.dept_id → departments.dept_id`).

Trong các ví dụ dưới đây, bảng `departments` có 4 phòng (10 Sales, 20 IT, 30 HR, 40 Legal) và bảng `staff` có 6 người (An, Bình thuộc phòng 10; Chi, Dũng, Hà thuộc phòng 20; **Lan có `dept_id = NULL`**).

## 2. Cú pháp `INNER JOIN`

```sql
SELECT s.name, d.dept_name, d.location
FROM staff AS s
INNER JOIN departments AS d
  ON s.dept_id = d.dept_id;
```

- Từ khóa `JOIN` viết gọn tương đương `INNER JOIN`.
- Điều kiện nối đặt sau **`ON`**.
- **Chỉ giữ lại những cặp dòng khớp điều kiện `ON` ở cả hai bảng:**
  - `Lan` (`dept_id IS NULL`) bị loại vì `NULL = dept_id` không bao giờ đúng.
  - Phòng `HR (30)` và `Legal (40)` chưa có nhân viên nào nên cũng không xuất hiện.
  - Kết quả chỉ gồm **5 dòng** (An, Bình, Chi, Dũng, Hà).

## 3. Bí danh bảng và lỗi tên cột mơ hồ (`ambiguous column`)

Khi cả hai bảng đều có cột cùng tên (như `dept_id`), viết `SELECT dept_id ...` sẽ bị PostgreSQL báo lỗi **`column reference "dept_id" is ambiguous`**. Luôn gắn tiền tố tên bảng hoặc bí danh: `s.dept_id` hoặc `d.dept_id`.

## 4. Nối nhiều hơn hai bảng

Bạn có thể nối liên tiếp nhiều bảng bằng nhiều mệnh đề `INNER JOIN`:

```sql
SELECT p.proj_name, d.dept_name, s.name AS leader
FROM projects AS p
INNER JOIN departments AS d ON p.dept_id = d.dept_id
INNER JOIN staff AS s ON p.lead_emp_id = s.emp_id;
```

Dự án `Audit` (mã 104) có `lead_emp_id IS NULL` nên bị loại ở phép `INNER JOIN` thứ hai; kết quả còn 3 dự án (`CRM`, `Cloud`, `Portal`).

## 5. Cẩn thận hiện tượng nhân dòng và tích Descartes

| Lỗi thường gặp | Hậu quả |
|---|---|
| **Quan hệ 1–nhiều (1 phòng → nhiều nhân viên)** | Một dòng phòng ban sẽ lặp lại tương ứng với số nhân viên thuộc phòng đó. Nếu `SUM(d.budget)` trực tiếp sau khi nối, ngân sách bị cộng lặp nhiều lần! |
| **Quên `ON` hoặc dùng `CROSS JOIN` nhầm** | Tạo **tích Descartes**: bảng 6 dòng nối bảng 4 dòng sinh ra `6 × 4 = 24` dòng mọi cặp ghép. |
| **Dùng cú pháp cũ `FROM a, b WHERE ...`** | Dễ quên điều kiện nối và khó phân biệt với điều kiện lọc; luôn ưu tiên `INNER JOIN ... ON`. |

## 6. Tóm tắt

1. `INNER JOIN` (hoặc `JOIN`) chỉ trả về các dòng có giá trị khớp ở **cả hai bảng**; các dòng `NULL` hoặc chưa có cặp khớp bị loại bỏ.
2. Luôn đặt bí danh bảng (`s`, `d`, `p`) và ghi rõ tiền tố cho các cột trùng tên.
3. Khi nối quan hệ 1–nhiều, kiểm tra số dòng kết quả trước khi dùng `SUM` / `COUNT` để tránh nhân đôi số liệu.
