Chương trình chạy từ trên xuống. Hai công cụ thay đổi dòng chảy đó là **rẽ nhánh** (chọn làm việc gì) và **vòng lặp** (làm lại bao nhiêu lần).

## 1. Rẽ nhánh if / elif / else

```python
diem = 8.2
if diem >= 8:
    print("Giỏi")
elif diem >= 6.5:
    print("Khá")
elif diem >= 5:
    print("Trung bình")
else:
    print("Yếu")
```

- Python xét lần lượt từ trên xuống, gặp điều kiện **đúng đầu tiên** thì chạy nhánh đó và **bỏ qua phần còn lại**.
- Vì vậy điều kiện hẹp (`>= 8`) phải đặt trước điều kiện rộng (`>= 5`). Đảo ngược thứ tự thì ai trên 5 điểm cũng thành "Trung bình".
- Khối lệnh được xác định bằng **thụt lề** (4 dấu cách).

## 2. Kết hợp điều kiện

| Toán tử | Đúng khi | Ví dụ |
|---|---|---|
| `and` | cả hai đúng | `x >= 1 and x <= 10` (trong đoạn 1..10) |
| `or` | ít nhất một đúng | `x < 1 or x > 10` (ngoài đoạn) |
| `not` | đảo ngược | `not da_nop_bai` |

Python cho viết gọn `1 <= x <= 10`.

## 3. Vòng for và range

```python
for i in range(1, 6):
    print(i)          # 1 2 3 4 5
```

| Lệnh | Giá trị của i |
|---|---|
| `range(5)` | 0, 1, 2, 3, 4 |
| `range(1, 5)` | 1, 2, 3, 4 |
| `range(0, 10, 3)` | 0, 3, 6, 9 |
| `range(10, 0, -2)` | 10, 8, 6, 4, 2 |

Quy tắc vàng: **range không bao giờ gồm giá trị stop**. Số lần lặp của `range(a, b)` là `b - a`.

## 4. Vòng while

Dùng khi chưa biết trước số lần lặp, chỉ biết điều kiện dừng:

```python
so_tien = 100
nam = 0
while so_tien < 200:
    so_tien *= 1.07   # lãi 7%/năm
    nam += 1
print(nam)            # 11
```

Nếu biến trong điều kiện không bao giờ thay đổi, vòng lặp chạy **vô hạn**.

## 5. break và continue

- `break`: thoát hẳn vòng lặp.
- `continue`: bỏ phần còn lại của vòng hiện tại, sang vòng kế tiếp.

```python
for i in range(1, 10):
    if i % 2 == 0:
        continue      # bỏ số chẵn
    if i > 5:
        break         # dừng khi vượt 5
    print(i)          # 1 3 5
```

## Lỗi thường gặp

| Lỗi | Hậu quả |
|---|---|
| Nghĩ `range(1, 5)` gồm 5 | Thiếu một vòng (lệch một đơn vị) |
| Đặt `elif` rộng trước `elif` hẹp | Nhánh hẹp không bao giờ chạy |
| Dùng `or` thay vì `and` khi kiểm tra khoảng | Mọi giá trị đều thỏa |
| Quên tăng biến đếm trong `while` | Lặp vô hạn |

## Tóm tắt

- if/elif/else chạy đúng **một** nhánh: nhánh đúng đầu tiên.
- `range(start, stop, step)` không gồm stop.
- `while` cần điều kiện dừng thay đổi được.
- Lập bảng giá trị biến qua từng vòng để kiểm tra kết quả.
