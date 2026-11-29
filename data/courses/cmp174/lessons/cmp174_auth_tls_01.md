Hai câu hỏi tách biệt: **bạn là ai?** (xác thực) và **bạn được làm gì?** (phân quyền). Bài này về xác thực và kênh an toàn HTTPS.

## 1. Các yếu tố xác thực

| Nhóm | Ví dụ |
|---|---|
| Thứ bạn **biết** | Mật khẩu, mã PIN |
| Thứ bạn **có** | Điện thoại nhận OTP, ứng dụng Authenticator, khóa USB |
| Thứ bạn **là** | Vân tay, khuôn mặt |

**MFA** kết hợp ít nhất hai nhóm khác nhau: lộ mật khẩu vẫn chưa vào được.

## 2. Phiên (session) và cookie

1. Đăng nhập đúng → máy chủ tạo phiên, lưu ở máy chủ, gửi **mã phiên** trong cookie.
2. Mỗi request, trình duyệt tự gửi cookie; máy chủ tra phiên.

Cookie phiên nên có:

| Thuộc tính | Tác dụng |
|---|---|
| `HttpOnly` | JavaScript không đọc được (giảm thiệt hại XSS) |
| `Secure` | Chỉ gửi qua HTTPS |
| `SameSite=Lax` | Không gửi kèm request từ trang khác (chống CSRF) |

Ưu điểm: **thu hồi ngay** (xoá phiên khi đổi mật khẩu, đăng xuất).

## 3. JWT

```
eyJhbGciOiJIUzI1NiJ9 . eyJzdWIiOiI3Iiwicm9sZSI6InN2IiwiZXhwIjoxNzY0fQ . k2Fz...
      header                         payload (base64)                    chữ ký
```

- Payload chỉ **base64**, ai cũng giải ra đọc được → **không** đặt dữ liệu nhạy cảm.
- **Chữ ký** do máy chủ tạo bằng khóa bí mật: sửa payload (ví dụ đổi `role`) là chữ ký sai, bị từ chối.
- Gửi qua header `Authorization: Bearer <token>`.
- Máy chủ không lưu trạng thái → **khó thu hồi**, nên access token để **hạn ngắn** (trường `exp`), kèm refresh token.

## 4. HTTPS và TLS

HTTPS = HTTP chạy trong kênh **TLS**. Bắt tay TLS (giản lược):

1. Trình duyệt chào, máy chủ gửi **chứng chỉ** (khóa công khai + tên miền, do **CA** tin cậy ký).
2. Trình duyệt kiểm tra chữ ký CA, tên miền, hạn dùng → chắc chắn đúng máy chủ.
3. Hai bên thỏa thuận **khóa phiên đối xứng** (nhờ mật mã bất đối xứng).
4. Toàn bộ dữ liệu sau đó mã hóa bằng khóa phiên (AES) – nhanh.

TLS đạt cả ba: **bí mật** (mã hóa), **toàn vẹn** (mã xác thực thông điệp), **xác thực máy chủ** (chứng chỉ).

## Lỗi thường gặp

- Nghĩ payload JWT là bí mật.
- Cookie phiên thiếu HttpOnly/Secure.
- Đổi mật khẩu nhưng không hủy các phiên cũ.
- Nghĩ chứng chỉ dùng để mã hóa toàn bộ dữ liệu bằng RSA.

## Tóm tắt

- Xác thực ≠ phân quyền; MFA kết hợp nhiều nhóm yếu tố.
- Session: lưu ở máy chủ, thu hồi dễ; JWT: tự chứa, ký để chống sửa, hạn ngắn.
- TLS: chứng chỉ xác thực máy chủ, khóa phiên đối xứng mã hóa dữ liệu.
