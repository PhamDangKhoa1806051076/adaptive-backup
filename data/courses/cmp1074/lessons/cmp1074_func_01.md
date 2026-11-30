Khi chương trình dài ra, ta **chia nhỏ** thành các hàm: mỗi hàm làm một việc, có tên rõ ràng, gọi lại được nhiều lần.

## 1. Định nghĩa và gọi hàm

```python
def dien_tich_hcn(dai, rong):
    return dai * rong

s = dien_tich_hcn(5, 3)   # s = 15
```

- `dai`, `rong` là **tham số** (tên trong định nghĩa); `5`, `3` là **đối số** (giá trị khi gọi).
- `return` đưa kết quả về nơi gọi **và kết thúc hàm ngay lập tức**. Lệnh viết sau `return` trong cùng nhánh không bao giờ chạy.

## 2. print khác return

```python
def in_tong(a, b):
    print(a + b)       # chỉ hiển thị

def tinh_tong(a, b):
    return a + b       # trả giá trị

x = in_tong(2, 3)      # màn hình hiện 5, nhưng x = None
y = tinh_tong(2, 3)    # y = 5, dùng tiếp được: y * 2
```

Hàm không có `return` (hoặc `return` trống) trả về `None`. Đây là lỗi rất hay gặp: "hàm chạy đúng mà biến nhận được lại là None".

## 3. Tham số mặc định

```python
def chao(ten, loi="Xin chào"):
    return loi + " " + ten

chao("An")            # "Xin chào An"
chao("An", "Hello")   # "Hello An"
```

## 4. Phạm vi biến

```python
x = 10                # biến toàn cục

def doi():
    x = 5             # biến CỤC BỘ mới, không đụng x bên ngoài
    y = 1             # chỉ sống trong hàm

doi()
print(x)              # 10
print(y)              # NameError: y không tồn tại ở ngoài
```

- Gán một tên bên trong hàm là tạo biến cục bộ.
- Muốn dùng kết quả ở ngoài: **trả về bằng return**, đừng dựa vào biến toàn cục.
- Chỉ khi thật cần mới dùng `global x` để gán biến toàn cục.

## 5. Thụt lề quyết định nơi return chạy

```python
def tong_le(ds):
    tong = 0
    for so in ds:
        if so % 2 == 1:
            tong += so
    return tong        # ngang hàng với for: chạy SAU khi duyệt hết
```

Nếu thụt `return tong` vào trong vòng `for`, hàm sẽ dừng ngay ở phần tử đầu tiên.

## Lỗi thường gặp

| Lỗi | Dấu hiệu |
|---|---|
| Dùng `print` thay cho `return` | Biến nhận kết quả là `None` |
| `return` thụt lề trong vòng lặp | Kết quả chỉ tính phần tử đầu |
| Dùng biến cục bộ ở ngoài hàm | `NameError` |
| Nghĩ gán trong hàm sẽ đổi biến toàn cục | Giá trị bên ngoài không đổi |

## Tóm tắt

- `def ten(tham_so): ... return gia_tri`.
- `return` trả giá trị và kết thúc hàm; không return thì nhận `None`.
- Biến tạo trong hàm chỉ sống trong hàm.
- Mỗi hàm nên làm một việc; tên hàm nói rõ việc đó.
