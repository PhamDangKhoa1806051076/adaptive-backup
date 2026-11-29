Bảo mật thông tin trả lời câu hỏi: **bảo vệ cái gì, khỏi ai, bằng cách nào**. Bài này đặt nền: ba mục tiêu bảo mật và ba công cụ mật mã cơ bản.

## 1. Bộ ba CIA

| Mục tiêu | Ý nghĩa | Bị vi phạm khi |
|---|---|---|
| **C**onfidentiality – Bí mật | Chỉ người được phép mới đọc | Lộ bảng điểm, lộ mật khẩu |
| **I**ntegrity – Toàn vẹn | Dữ liệu không bị sửa trái phép | Ai đó sửa điểm, sửa số tiền chuyển |
| **A**vailability – Sẵn sàng | Người dùng hợp lệ dùng được khi cần | DDoS, mã độc tống tiền khóa máy chủ |

Mọi sự cố đều quy về ít nhất một trong ba mục tiêu này.

## 2. Mã hóa đối xứng

Dùng **một khóa chung** để mã hóa và giải mã. Ví dụ: **AES**.

- Rất **nhanh**, dùng cho dữ liệu lớn (ổ đĩa, file, nội dung phiên HTTPS).
- Khó khăn: hai bên phải **trao khóa an toàn** trước.

## 3. Mã hóa bất đối xứng

Mỗi người có **cặp khóa**: khóa công khai (ai cũng biết) và khóa riêng (chỉ mình giữ). Ví dụ: **RSA**, **ECC**.

| Mục đích | An dùng khóa | Bình dùng khóa |
|---|---|---|
| Gửi tin bí mật cho Bình | **Công khai của Bình** để mã hóa | Riêng của Bình để giải mã |
| Ký văn bản để Bình kiểm chứng | **Riêng của An** để ký | Công khai của An để kiểm tra |

- Chậm hơn đối xứng nhiều → thực tế dùng để **trao khóa đối xứng** và **ký số**.

## 4. Hàm băm

Biến dữ liệu bất kỳ thành chuỗi độ dài cố định. Ví dụ **SHA-256**.

- **Một chiều**: không có khóa, không "giải băm" được.
- Đổi 1 bit đầu vào → đầu ra khác hoàn toàn.
- Dùng để **kiểm tra toàn vẹn**: so mã băm file tải về với mã công bố.

| | Hàm băm | Mã hóa |
|---|---|---|
| Có khóa | Không | Có |
| Lấy lại dữ liệu gốc | Không | Có (với khóa đúng) |
| Mục đích | Toàn vẹn, lưu mật khẩu | Bí mật |

## 5. Lưu mật khẩu đúng cách

```
Đăng ký:   luu = bcrypt(mat_khau, salt_ngau_nhien)
Đăng nhập: so sánh bcrypt(mat_khau_nhap, salt) với luu
```

- **Không** lưu nguyên văn, **không** mã hóa AES (lộ khóa là lộ hết).
- Dùng hàm băm **chậm, có muối**: bcrypt, scrypt, argon2. MD5/SHA-1 quá nhanh để dò.

## Lỗi thường gặp

- Nói "mã hóa mật khẩu bằng MD5" (MD5 là băm, và đã lỗi thời).
- Mã hóa gửi Bình bằng khóa riêng của mình.
- Nghĩ mã băm khớp nghĩa là file không có mã độc.

## Tóm tắt

- CIA: bí mật, toàn vẹn, sẵn sàng.
- Đối xứng nhanh, một khóa; bất đối xứng hai khóa, dùng trao khóa và ký số.
- Băm một chiều cho toàn vẹn; mật khẩu dùng bcrypt/argon2 có muối.
