Tầng giao vận đưa dữ liệu tới **đúng ứng dụng** trên máy, tầng ứng dụng là các dịch vụ ta dùng hằng ngày: web, DNS, email.

## 1. TCP và UDP

| | TCP | UDP |
|---|---|---|
| Kết nối | Có (bắt tay trước) | Không |
| Tin cậy | Gửi lại gói mất, đúng thứ tự | Không bảo đảm |
| Tốc độ | Chậm hơn, header lớn | Nhanh, nhẹ |
| Dùng cho | Web, email, tải file, SSH | DNS, video call, streaming, game |

Gọi video chọn UDP vì **gói đến muộn còn tệ hơn gói mất**.

## 2. Bắt tay 3 bước (TCP)

```
Client                     Server
  | ---- SYN (seq=x) ------> |
  | <--- SYN/ACK (seq=y, ack=x+1) |
  | ---- ACK (ack=y+1) ----> |
  |   kết nối đã mở, truyền dữ liệu   |
```

Đóng kết nối dùng cờ **FIN**.

## 3. Cổng (port)

| Cổng | Giao thức |
|---|---|
| 22 | SSH |
| 25 | SMTP |
| 53 | DNS (UDP, TCP khi phản hồi lớn) |
| 80 | HTTP |
| 443 | HTTPS |

Một kết nối được xác định bởi (IP nguồn, cổng nguồn, IP đích, cổng đích, giao thức).

## 4. DNS

Con người nhớ tên `hutech.edu.vn`, máy cần IP. **DNS** phân giải tên thành IP:

1. Trình duyệt/hệ điều hành xem bộ nhớ đệm.
2. Hỏi máy chủ DNS phân giải (của nhà mạng hoặc 8.8.8.8).
3. Máy chủ này hỏi lần lượt: máy chủ gốc → máy chủ `.vn` → máy chủ của `edu.vn` → nhận IP.
4. Kết quả được lưu đệm theo thời gian TTL.

## 5. Từ gõ địa chỉ tới trang hiện ra

Gõ `https://hutech.edu.vn`:

1. **DNS**: tên → IP.
2. **TCP**: bắt tay 3 bước tới IP đó, cổng 443.
3. **TLS**: trao đổi khóa, kiểm tra chứng chỉ của máy chủ.
4. **HTTP**: gửi `GET /`, nhận HTML.
5. Trình duyệt tải thêm CSS, JS, ảnh (lặp lại các bước trên nếu khác tên miền).

## 6. HTTP và HTTPS

- **HTTP** (cổng 80): văn bản rõ, ai đứng giữa cũng đọc/sửa được.
- **HTTPS** (cổng 443) = HTTP **bên trong TLS**: mã hóa nội dung, chống sửa đổi, xác thực máy chủ bằng chứng chỉ.

## Lỗi thường gặp

- Nghĩ UDP "kém" nên không ai dùng.
- Nhầm thứ tự: gửi HTTP trước khi có kết nối TCP.
- Nhầm cổng 80 với 443, 53 với 22.
- Nghĩ HTTPS bỏ qua DNS.

## Tóm tắt

- TCP tin cậy, có bắt tay SYN – SYN/ACK – ACK; UDP nhanh, không kết nối.
- 53 DNS, 80 HTTP, 443 HTTPS, 22 SSH.
- Truy cập web: DNS → TCP → TLS → HTTP.
