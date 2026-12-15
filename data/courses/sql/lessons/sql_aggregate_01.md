Đến giờ mỗi dòng kết quả ứng với một dòng của bảng. Bài này trả lời các câu hỏi thống kê: *có bao nhiêu nhân viên, lương trung bình mỗi phòng là bao nhiêu, phòng nào đông nhất*. Ví dụ dùng bảng `employees` ở bài 1.

## 1. Hàm tổng hợp

| Hàm | Kết quả trên bảng mẫu |
|---|---|
| `COUNT(*)` | 8: đếm mọi dòng |
| `COUNT(bonus)` | 5: chỉ đếm giá trị khác NULL |
| `COUNT(DISTINCT bonus)` | 4: bỏ NULL và bỏ trùng (1, 2, 3, 5) |
| `SUM(salary)` | 120 |
| `AVG(salary)` | 15 |
| `MIN(salary)`, `MAX(salary)` | 9, 25 |

Hàm tổng hợp **bỏ qua NULL** (trừ `COUNT(*)`). Vì vậy `AVG(bonus)` = 13 / 5 = **2,6**, không phải 13 / 8. Muốn coi NULL là 0: `AVG(COALESCE(bonus, 0))`.

Không có GROUP BY thì cả bảng là một nhóm, kết quả chỉ có **một dòng**. `MAX(salary)` trả về giá trị 25, không trả tên người có lương đó.

## 2. Gộp nhóm: GROUP BY

```sql
SELECT department, COUNT(*) AS so_nv, AVG(salary) AS luong_tb
FROM employees
GROUP BY department;
```

| department | so_nv | luong_tb |
|---|---|---|
| HR | 2 | 10,5 |
| IT | 3 | 18 |
| Sales | 3 | 15 |

GROUP BY chia các dòng thành nhóm theo giá trị cột, rồi tính hàm tổng hợp **riêng cho từng nhóm**. Số dòng kết quả bằng số nhóm.

**Quy tắc vàng:** khi có GROUP BY, mỗi cột trong SELECT phải nằm trong GROUP BY **hoặc** trong một hàm tổng hợp.

```sql
SELECT department, name, COUNT(*) FROM employees GROUP BY department;  -- lỗi
```

Mỗi phòng có nhiều tên, cơ sở dữ liệu không biết lấy tên nào nên báo lỗi.

## 3. Lọc nhóm: HAVING

```sql
SELECT department, COUNT(*)
FROM employees
GROUP BY department
HAVING COUNT(*) > 2;      -- Sales, IT
```

| | WHERE | HAVING |
|---|---|---|
| Lọc gì | từng **dòng** | từng **nhóm** |
| Khi nào | **trước** khi gộp | **sau** khi gộp |
| Dùng hàm tổng hợp | không | có |

`WHERE COUNT(*) > 2` là lỗi vì lúc WHERE chạy chưa có nhóm nào để đếm.

## 4. Kết hợp đủ các mệnh đề

*Phòng nào có lương trung bình trên 15, chỉ tính nhân viên vào làm từ năm 2020?*

```sql
SELECT department, AVG(salary)
FROM employees
WHERE hire_date >= '2020-01-01'      -- lọc nhân viên (dòng)
GROUP BY department
HAVING AVG(salary) > 15              -- lọc phòng (nhóm)
ORDER BY AVG(salary) DESC;
```

Thứ tự xử lý đầy đủ:

1. **FROM**: đọc bảng
2. **WHERE**: lọc dòng
3. **GROUP BY**: gộp nhóm
4. **HAVING**: lọc nhóm
5. **SELECT**: tính cột, đặt bí danh
6. **ORDER BY**: sắp xếp
7. **LIMIT**: cắt số dòng

Ví dụ: phòng có tổng lương lớn nhất

```sql
SELECT department, SUM(salary) FROM employees
GROUP BY department ORDER BY SUM(salary) DESC LIMIT 1;    -- IT, 54
```
