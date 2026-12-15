Dữ liệu có **thứ tự** giúp tìm kiếm cực nhanh. Bài này gồm tìm kiếm nhị phân, so sánh các cách sắp xếp và cây tìm kiếm nhị phân.

## 1. Tìm kiếm nhị phân

Điều kiện: mảng **đã sắp xếp**. Mỗi bước so x với phần tử giữa rồi bỏ một nửa.

```python
def tim(a, x):
    lo, hi = 0, len(a) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if a[mid] == x:
            return mid
        elif a[mid] < x:
            lo = mid + 1      # x nằm bên phải, loại luôn a[mid]
        else:
            hi = mid - 1      # x nằm bên trái
    return -1
```

- Độ phức tạp **O(log n)**: 1 triệu phần tử chỉ cần khoảng **20** lần so sánh.
- Viết `lo = mid` thay vì `mid + 1` có thể làm vòng lặp kẹt mãi.

## 2. Sắp xếp

| Thuật toán | Trung bình | Xấu nhất | Ghi chú |
|---|---|---|---|
| Nổi bọt (bubble) | O(n²) | O(n²) | Dễ hiểu, chậm |
| Chèn (insertion) | O(n²) | O(n²) | Nhanh khi mảng gần như đã sắp |
| Trộn (merge) | O(n log n) | O(n log n) | Tốn thêm O(n) bộ nhớ |
| Nhanh (quick) | O(n log n) | O(n²) | Rất nhanh thực tế, xấu khi chọn chốt tệ |

Ý tưởng merge sort: chia đôi mảng đến khi còn 1 phần tử, rồi **trộn** hai nửa đã sắp thành một.

## 3. Cây tìm kiếm nhị phân (BST)

Mỗi nút có tối đa 2 con, và với **mọi** nút X:

- mọi giá trị ở cây con **trái** < X;
- mọi giá trị ở cây con **phải** > X.

Chèn lần lượt 50, 30, 70, 20, 40:

```
        50
       /  \
     30    70
    /  \
  20    40
```

Tìm 40: 40 < 50 → sang trái; 40 > 30 → sang phải; gặp 40. Chỉ đi **một nhánh**: chi phí O(chiều cao), khoảng O(log n) nếu cây cân bằng (nếu chèn dãy đã sắp, cây thành một đường thẳng và tệ thành O(n)).

## 4. Ba cách duyệt cây

| Cách | Thứ tự | Kết quả với cây trên |
|---|---|---|
| Tiền thứ tự (pre-order) | gốc → trái → phải | 50, 30, 20, 40, 70 |
| Trung thứ tự (in-order) | trái → gốc → phải | **20, 30, 40, 50, 70** |
| Hậu thứ tự (post-order) | trái → phải → gốc | 20, 40, 30, 70, 50 |

In-order của BST luôn cho **dãy tăng dần**.

## Lỗi thường gặp

- Dùng tìm kiếm nhị phân trên mảng chưa sắp xếp.
- Nhầm `lo = mid + 1` với `hi = mid - 1`.
- Chỉ kiểm tra con trực tiếp khi xét quy tắc BST.
- Nhầm ba cách duyệt cây.

## Tóm tắt

- Tìm kiếm nhị phân: mảng đã sắp, O(log n).
- Merge sort luôn O(n log n); bubble/insertion O(n²).
- BST: trái nhỏ, phải lớn; in-order ra dãy tăng.
