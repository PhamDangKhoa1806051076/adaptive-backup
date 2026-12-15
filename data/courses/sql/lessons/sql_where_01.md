SELECT ở bài trước trả về mọi dòng. Muốn chỉ lấy những dòng thỏa điều kiện, thêm **WHERE** ngay sau FROM. Ví dụ dùng bảng `employees` ở bài 1.

```sql
SELECT name, salary FROM employees WHERE department = 'IT';
```

## 1. Toán tử so sánh

| Toán tử | Nghĩa | Ví dụ |
|---|---|---|
| `=` | bằng | `department = 'IT'` |
| `<>` (hoặc `!=`) | khác | `department <> 'HR'` |
| `>` `<` | lớn hơn, nhỏ hơn | `salary > 15` (không gồm 15) |
| `>=` `<=` | lớn/nhỏ hơn hoặc bằng | `salary >= 15` (gồm 15) |

- **Chuỗi và ngày đặt trong nháy đơn**: `'IT'`, `'2021-06-01'`. Trong PostgreSQL, nháy kép `"IT"` là tên cột, không phải chuỗi.
- So sánh bằng dùng **một** dấu `=`, không dùng `==`.
- Ngày so sánh theo đủ năm-tháng-ngày: `hire_date >= '2021-06-01'` không gồm An (2021-03-01).

## 2. Nối nhiều điều kiện: AND, OR, NOT

```sql
WHERE department = 'IT' AND salary > 15      -- cả hai cùng đúng
WHERE city = 'Hà Nội' OR city = 'Đà Nẵng'    -- một trong hai đúng
WHERE NOT (department = 'HR')
```

**AND được ưu tiên trước OR.** Câu dưới đây được hiểu là *Sales, hoặc (IT và lương > 15)*:

```sql
WHERE department = 'Sales' OR department = 'IT' AND salary > 15         -- 5 dòng
WHERE (department = 'Sales' OR department = 'IT') AND salary > 15       -- 3 dòng
```

Trộn AND và OR thì luôn thêm ngoặc cho rõ ý.

## 3. IN, BETWEEN

```sql
WHERE city IN ('Hà Nội', 'Đà Nẵng')     -- = city = 'Hà Nội' OR city = 'Đà Nẵng'
WHERE salary BETWEEN 10 AND 15          -- = salary >= 10 AND salary <= 15
```

BETWEEN **gồm cả hai đầu**: kết quả là An 12, Bình 15, Lan 10, Nga 11 (4 người).

## 4. Tìm theo mẫu: LIKE, ILIKE

| Ký tự | Nghĩa | Ví dụ |
|---|---|---|
| `%` | không hoặc nhiều ký tự | `name LIKE 'Tr%'`: bắt đầu bằng Tr |
| `_` | đúng một ký tự | `name LIKE 'A_'`: khớp "An", không khớp "Anh" |

Trong PostgreSQL, **LIKE phân biệt hoa thường**; dùng **ILIKE** để không phân biệt: `name ILIKE '%an%'` khớp cả "An" và "Lan". Dấu `=` không hiểu `%`: `name = 'Tr%'` chỉ khớp đúng chuỗi "Tr%".

## 5. NULL: không có giá trị

NULL không phải 0, không phải chuỗi rỗng, mà là "không biết". Mọi phép so sánh với NULL cho kết quả **UNKNOWN**, và WHERE chỉ giữ dòng có kết quả TRUE.

```sql
WHERE bonus = NULL        -- sai: không trả dòng nào
WHERE bonus IS NULL       -- đúng: Chi, Hà, Minh
WHERE bonus IS NOT NULL
```

Hệ quả hay bị bỏ sót:

- `WHERE bonus <> 2` trả về 3 dòng (Bình, Dũng, Lan), **không** gồm 3 dòng NULL.
- Muốn giữ cả dòng NULL: `WHERE bonus <> 2 OR bonus IS NULL`.
- `WHERE bonus NOT IN (2, NULL)` luôn rỗng: có NULL trong danh sách thì NOT IN không bao giờ TRUE.

## 6. WHERE chạy trước SELECT

Thứ tự xử lý: **FROM → WHERE → SELECT → ORDER BY → LIMIT**. Vì WHERE chạy trước SELECT nên **không dùng được bí danh**:

```sql
SELECT name, salary * 12 AS luong_nam FROM employees WHERE luong_nam > 200;   -- lỗi
SELECT name, salary * 12 AS luong_nam FROM employees WHERE salary * 12 > 200; -- đúng
```
