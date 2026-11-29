Chương trình nào cũng làm ba việc: **nhận dữ liệu, xử lý, trả kết quả**. Để giữ dữ liệu trong lúc xử lý, ta dùng **biến**. Khóa này dùng Python vì cú pháp gọn, dễ đọc; tư duy giống hệt C/C++ hay Java.

## 1. Biến và phép gán

```python
ten = "An"        # chuỗi (str)
tuoi = 19         # số nguyên (int)
diem_tb = 7.5     # số thực (float)
da_dong_hoc_phi = True   # logic (bool)
```

- Dấu `=` là **gán**: tính vế phải rồi cất vào tên ở vế trái. Không phải "bằng" trong toán.
- `tuoi = tuoi + 1` là hợp lệ: lấy giá trị cũ cộng 1 rồi gán lại. Viết gọn: `tuoi += 1`.
- Sau `b = a`, đổi `a` không làm `b` đổi theo (với số và chuỗi).

## 2. Kiểu dữ liệu cơ bản

| Kiểu | Ví dụ | Ghi chú |
|---|---|---|
| `int` | `19`, `-3` | Số nguyên |
| `float` | `7.5`, `3.0` | Số thực |
| `str` | `"An"`, `'19'` | Chuỗi; `'19'` là chữ, không phải số |
| `bool` | `True`, `False` | Kết quả của phép so sánh |

Dùng `type(x)` để xem kiểu của `x`.

## 3. Toán tử số học

| Phép | Ý nghĩa | `7 ? 2` |
|---|---|---|
| `+ - *` | cộng, trừ, nhân | 9, 5, 14 |
| `/` | chia thường, **luôn ra float** | 3.5 |
| `//` | chia lấy phần nguyên | 3 |
| `%` | phần dư | 1 |
| `**` | lũy thừa | 49 |

Thứ tự ưu tiên: `**` → `* / // %` → `+ -`. Ví dụ `2 + 3 * 2 ** 2 = 2 + 3 * 4 = 14`. Không chắc thì thêm ngoặc.

## 4. Ép kiểu và nhập dữ liệu

`input()` **luôn trả về chuỗi**. Muốn tính toán phải đổi kiểu:

```python
tuoi = int(input("Tuổi: "))   # "19" → 19
can_nang = float(input("Cân nặng: "))
print("Năm sau bạn " + str(tuoi + 1) + " tuổi")
```

- Chuỗi + chuỗi = nối: `"5" + "1"` → `"51"`.
- Chuỗi + số = **lỗi** `TypeError`.
- Chuỗi * số nguyên = lặp: `"5" * 3` → `"555"`.

## 5. So sánh

`==` (bằng), `!=` (khác), `<`, `>`, `<=`, `>=` đều trả về `True`/`False`. Đừng nhầm `=` (gán) với `==` (so sánh).

## Lỗi thường gặp

| Lỗi | Sửa |
|---|---|
| Cộng thẳng kết quả `input()` với số | Bọc `int(...)` hoặc `float(...)` |
| Nghĩ `7 / 2` ra `3` | Muốn phần nguyên dùng `//` |
| Viết `if x = 5:` | So sánh dùng `==` |

## Tóm tắt

- Biến giữ dữ liệu; `=` là gán.
- 4 kiểu cơ bản: `int`, `float`, `str`, `bool`.
- `/` ra số thực, `//` lấy phần nguyên, `%` lấy dư.
- Dữ liệu nhập vào là chuỗi, nhớ ép kiểu trước khi tính.
