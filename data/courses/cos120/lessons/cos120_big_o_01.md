Cùng một bài toán có nhiều cách giải. Để so sánh "cách nào nhanh hơn" mà không phụ thuộc máy tính, ta đếm **số phép toán tăng thế nào khi dữ liệu n lớn dần**. Cách viết đó gọi là **Big-O**.

## 1. Ý tưởng Big-O

- Chỉ quan tâm khi n **rất lớn**.
- **Bỏ hằng số và số hạng bậc thấp**: `3n² + 100n + 5000` → `O(n²)`.
- Big-O mô tả **tốc độ tăng**, không phải số giây.

## 2. Các bậc thường gặp

| Big-O | Tên | Ví dụ | n = 1.000.000 |
|---|---|---|---|
| O(1) | hằng số | truy cập `a[i]` | 1 bước |
| O(log n) | logarit | tìm kiếm nhị phân | ~20 bước |
| O(n) | tuyến tính | duyệt mảng | 10⁶ bước |
| O(n log n) | | merge sort | ~2·10⁷ bước |
| O(n²) | bậc hai | hai vòng lặp lồng | 10¹² bước (quá chậm) |

## 3. Đọc Big-O từ code

```python
for x in a:              # n lần → O(n)
    tong += x

for i in range(n):       # lồng nhau → n · n = O(n²)
    for j in range(n):
        dem += 1

i = 1
while i < n:             # i nhân đôi → O(log n)
    i *= 2
```

- Vòng lặp **nối tiếp**: cộng (`O(n) + O(n) = O(n)`).
- Vòng lặp **lồng nhau**: nhân.
- Biến **nhân/chia đôi** mỗi vòng: `log n`.

## 4. Mảng (array)

Mảng lưu các phần tử **liên tiếp** trong bộ nhớ, nên:

| Thao tác | Chi phí | Vì sao |
|---|---|---|
| Truy cập `a[i]` | O(1) | Tính thẳng địa chỉ từ chỉ số |
| Tìm giá trị x (chưa sắp xếp) | O(n) | Phải xét lần lượt |
| Thêm ở cuối | O(1)* | Khi còn chỗ trống |
| Chèn/xoá ở giữa | O(n) | Phải dời các phần tử phía sau |

## Lỗi thường gặp

| Nhầm | Đúng |
|---|---|
| Hai vòng nối tiếp là O(n²) | Là O(n); chỉ **lồng nhau** mới nhân |
| Viết O(3n), O(n/2) | Bỏ hằng số: O(n) |
| Mọi thao tác trên mảng đều O(1) | Chỉ truy cập theo chỉ số là O(1) |

## Tóm tắt

- Big-O = tốc độ tăng số phép toán khi n lớn; bỏ hằng số, giữ bậc cao nhất.
- Lồng nhau nhân, nối tiếp cộng, chia đôi ra log n.
- Mảng: truy cập O(1), chèn/xoá giữa O(n).
