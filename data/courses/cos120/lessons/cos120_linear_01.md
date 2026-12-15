Ngoài mảng, có ba cấu trúc tuyến tính dùng rất nhiều: **danh sách liên kết**, **Stack** và **Queue**.

## 1. Danh sách liên kết đơn

Mỗi **nút** chứa dữ liệu và con trỏ `next` tới nút kế tiếp; `head` trỏ tới nút đầu, nút cuối có `next = None`.

```
head → [10 | •] → [20 | •] → [30 | None]
```

Thêm vào đầu (O(1)) — **nối trước, dời head sau**:

```python
moi = Node(5)
moi.next = head     # 1. nút mới trỏ vào danh sách cũ
head = moi          # 2. head trỏ vào nút mới
```

Đảo hai lệnh thì `moi.next` trỏ vào chính nó và danh sách cũ bị mất.

| Thao tác | Mảng | Danh sách liên kết |
|---|---|---|
| Truy cập phần tử thứ k | O(1) | O(k) – phải đi theo next |
| Thêm/xoá ở đầu | O(n) | O(1) |

## 2. Stack – vào sau ra trước (LIFO)

Như chồng đĩa: chỉ thao tác ở **đỉnh**.

- `push(x)`: đặt x lên đỉnh; `pop()`: lấy phần tử ở đỉnh; `peek()`: xem đỉnh.
- push 1, 2, 3 rồi pop → được **3**.

Ứng dụng: Hoàn tác (Undo), nút Back trình duyệt, lời gọi hàm (call stack), **kiểm tra ngoặc**:

```
Duyệt "( [ ] )":  (  → push    [  → push
                  ]  → pop '[' khớp    )  → pop '(' khớp
Cuối cùng Stack rỗng → hợp lệ
```

Với `( [ ) ]`: gặp `)` nhưng đỉnh là `[` → **không hợp lệ**, dù số ngoặc mở bằng số ngoặc đóng.

## 3. Queue – vào trước ra trước (FIFO)

Như hàng người chờ: thêm ở **cuối**, lấy ở **đầu**.

- `enqueue(x)`: thêm vào cuối; `dequeue()`: lấy phần tử ở đầu.
- enqueue A, B, C rồi dequeue → được **A**.

Ứng dụng: hàng đợi máy in, xử lý yêu cầu theo lượt, duyệt đồ thị theo chiều rộng (BFS).

## 4. Chọn cấu trúc nào?

| Tình huống | Cấu trúc |
|---|---|
| Cần xử lý việc **gần nhất** trước | Stack |
| Cần xử lý việc **đến trước** trước | Queue |
| Cần truy cập theo chỉ số nhanh | Mảng |
| Thêm/xoá đầu liên tục | Danh sách liên kết |

## Lỗi thường gặp

- Nhầm LIFO và FIFO: Undo là Stack, máy in là Queue.
- Đổi `head` trước khi nối `next` → mất danh sách.
- Kiểm tra ngoặc chỉ bằng cách đếm số lượng.

## Tóm tắt

- Danh sách liên kết: thêm đầu O(1), truy cập thứ k O(k).
- Stack: LIFO, push/pop ở đỉnh.
- Queue: FIFO, vào cuối ra đầu.
