SQL (Structured Query Language) là ngôn ngữ để hỏi dữ liệu trong cơ sở dữ liệu quan hệ. Mọi câu hỏi "cho tôi xem dữ liệu" đều bắt đầu bằng **SELECT**. Cả khóa dùng chung một bảng mẫu:

Bảng **employees** (lương và thưởng tính theo triệu đồng; ô trống là NULL):

| id | name | department | salary | city | hire_date | bonus |
|---|---|---|---|---|---|---|
| 1 | An | Sales | 12 | Hà Nội | 2021-03-01 | 2 |
| 2 | Bình | Sales | 15 | Đà Nẵng | 2019-07-15 | 3 |
| 3 | Chi | IT | 20 | Hà Nội | 2020-01-10 | |
| 4 | Dũng | IT | 25 | TP.HCM | 2018-05-20 | 5 |
| 5 | Hà | IT | 9 | Hà Nội | 2023-02-01 | |
| 6 | Lan | HR | 10 | TP.HCM | 2022-09-12 | 1 |
| 7 | Minh | Sales | 18 | TP.HCM | 2020-11-30 | |
| 8 | Nga | HR | 11 | Hà Nội | 2021-06-05 | 2 |

## 1. Cú pháp cơ bản

```sql
SELECT <các cột> FROM <bảng>;
```

- `SELECT * FROM employees;` lấy mọi cột.
- `SELECT name, salary FROM employees;` lấy hai cột, **ngăn cách bằng dấu phẩy**.
- Từ khóa không phân biệt hoa thường (`select` = `SELECT`), nhưng nên viết hoa cho dễ đọc. Kết thúc câu bằng dấu `;`.

Lỗi hay gặp:

| Viết sai | Vì sao |
|---|---|
| `SELECT name salary FROM employees;` | Thiếu dấu phẩy: `salary` thành bí danh của `name`, chỉ ra 1 cột |
| `SELECT name, FROM employees;` | Dấu phẩy thừa trước FROM: lỗi cú pháp |
| `SELECT name, salary;` | Thiếu FROM: không biết lấy từ bảng nào |

## 2. Biểu thức và bí danh (AS)

```sql
SELECT name, salary * 12 AS luong_nam FROM employees;
```

SELECT tính biểu thức cho từng dòng và trả về như một cột mới **trong kết quả**. Bảng `employees` không bị sửa: SELECT chỉ đọc. `AS luong_nam` đặt tên hiển thị (bí danh) cho cột.

## 3. Bỏ dòng trùng: DISTINCT

```sql
SELECT DISTINCT department FROM employees;   -- 3 dòng: Sales, IT, HR
SELECT DISTINCT department, city FROM employees;   -- 7 dòng
```

DISTINCT xét **cả tổ hợp các cột** được chọn: hai dòng chỉ bị coi là trùng khi giống nhau ở mọi cột.

## 4. Sắp xếp: ORDER BY

```sql
SELECT name, salary FROM employees ORDER BY salary DESC;
SELECT name, department, salary FROM employees ORDER BY department, salary DESC;
```

- Mặc định tăng dần (**ASC**); ghi **DESC** để giảm dần.
- Mỗi cột có chiều riêng: ở câu thứ hai, `department` tăng dần, trong cùng phòng `salary` giảm dần.
- Có thể sắp theo cột không có trong SELECT, theo số thứ tự cột (`ORDER BY 2`) hoặc theo bí danh.
- **Không có ORDER BY thì thứ tự dòng không được bảo đảm.** Đừng dựa vào thứ tự "trông có vẻ đúng".

## 5. Lấy một phần: LIMIT và OFFSET

```sql
-- 3 người lương cao nhất
SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 3;      -- Dũng, Chi, Minh
-- bỏ 1 người đầu, lấy 2 người tiếp theo
SELECT name FROM employees ORDER BY salary DESC LIMIT 2 OFFSET 1;     -- Chi, Minh
```

LIMIT luôn đứng **sau** ORDER BY. `SELECT TOP 3 ...` là cú pháp của SQL Server, PostgreSQL không dùng.

## 6. Thứ tự xử lý

Câu lệnh được **viết** theo thứ tự SELECT → FROM → ORDER BY → LIMIT, nhưng được **xử lý** theo thứ tự:

1. **FROM**: đọc bảng
2. **SELECT**: tính các cột, đặt bí danh
3. **ORDER BY**: sắp xếp (đã biết bí danh, nên `ORDER BY luong_nam` dùng được)
4. **LIMIT / OFFSET**: cắt số dòng

Nhớ thứ tự này sẽ giải thích được nhiều lỗi ở các bài sau.
