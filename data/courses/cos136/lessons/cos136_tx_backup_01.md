Ngân hàng, bán vé, kho hàng đều có nhiều người cùng ghi dữ liệu một lúc và không được phép mất dữ liệu. Ba công cụ giữ an toàn: **giao dịch**, **kiểm soát đồng thời** và **sao lưu**.

## 1. Giao dịch

```sql
BEGIN;
UPDATE tai_khoan SET so_du = so_du - 1000000 WHERE ma = 'A';
UPDATE tai_khoan SET so_du = so_du + 1000000 WHERE ma = 'B';
COMMIT;      -- có lỗi giữa chừng thì ROLLBACK
```

## 2. Bốn tính chất ACID

| Tính chất | Ý nghĩa | Ví dụ chuyển tiền |
|---|---|---|
| **A**tomicity – nguyên tử | Tất cả hoặc không gì cả | Sập sau lệnh trừ → lệnh trừ bị hoàn tác |
| **C**onsistency – nhất quán | Luôn giữ đúng ràng buộc | Tổng tiền hệ thống không đổi, số dư không âm |
| **I**solation – cô lập | Giao dịch đồng thời không thấy dữ liệu dở của nhau | Người khác không thấy tiền "đang bay" |
| **D**urability – bền vững | Đã COMMIT thì không mất, kể cả mất điện | Nhờ nhật ký WAL đã ghi xuống đĩa |

## 3. Hiện tượng khi truy cập đồng thời

| Hiện tượng | Mô tả |
|---|---|
| Dirty read | Đọc dữ liệu giao dịch khác **chưa COMMIT** (sau đó có thể bị ROLLBACK) |
| Non-repeatable read | Đọc lại cùng dòng thấy giá trị khác vì giao dịch khác vừa COMMIT |
| Phantom read | Đọc lại cùng điều kiện thấy **số dòng** khác |
| Lost update | Hai người cùng đọc 10, cùng ghi 9 → mất một lần bán |

Mức cô lập càng cao càng chặn được nhiều hiện tượng nhưng càng chậm. PostgreSQL mặc định **READ COMMITTED** (chặn dirty read).

Chống lost update:

```sql
UPDATE kho SET ton = ton - 1 WHERE ma_sp = 7;           -- một lệnh nguyên tử
-- hoặc khóa dòng trước khi đọc để tính:
SELECT ton FROM kho WHERE ma_sp = 7 FOR UPDATE;
```

**Deadlock**: T1 giữ khóa dòng X chờ Y, T2 giữ Y chờ X. Hệ quản trị phát hiện và hủy một giao dịch.

## 4. Sao lưu và phục hồi

| Kiểu | Nội dung | Ghi chú |
|---|---|---|
| Toàn phần | Toàn bộ CSDL tại một thời điểm | `pg_dump`, chậm nhưng đơn giản |
| Gia tăng | Phần thay đổi từ lần trước | Nhanh, cần chuỗi bản đầy đủ |
| Nhật ký giao dịch (WAL) | Mọi thay đổi liên tục | Cho phép **phục hồi tới thời điểm** |

Ví dụ: sao lưu toàn phần lúc 0h, 10h lỡ `DROP TABLE` → khôi phục bản 0h rồi chạy lại nhật ký tới **9h59**. Lệnh xoá đã COMMIT nên ROLLBACK không cứu được.

## Lỗi thường gặp

- Nhầm Atomicity (tất cả hoặc không) với Durability (đã COMMIT thì không mất).
- Đọc giá trị, tính trong ứng dụng rồi ghi lại → lost update.
- Chỉ sao lưu toàn phần mà không giữ nhật ký → mất dữ liệu trong ngày.

## Tóm tắt

- BEGIN / COMMIT / ROLLBACK; ACID bảo vệ dữ liệu.
- Biết bốn hiện tượng đồng thời và cách chống lost update.
- Sao lưu định kỳ + nhật ký giao dịch = phục hồi tới bất kỳ thời điểm nào.
