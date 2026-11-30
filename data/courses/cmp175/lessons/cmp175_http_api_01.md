Frontend (trình duyệt) và backend (máy chủ) nói chuyện qua **HTTP**. Hiểu HTTP là hiểu cách mọi ứng dụng web hoạt động.

## 1. Request và Response

```
POST /api/students HTTP/1.1                 ← phương thức + đường dẫn
Content-Type: application/json              ← header
Authorization: Bearer eyJhbGciOi...

{"name": "An", "class": "D21"}              ← body
```

```
HTTP/1.1 201 Created                        ← mã trạng thái
Content-Type: application/json

{"id": 7, "name": "An", "class": "D21"}
```

## 2. REST API

Tài nguyên là **danh từ** trong URL; hành động là **phương thức**:

| Phương thức | URL | Ý nghĩa | Mã thường trả |
|---|---|---|---|
| GET | /students | Danh sách | 200 |
| GET | /students/7 | Một sinh viên | 200 / 404 |
| POST | /students | Tạo mới | 201 |
| PUT | /students/7 | Thay toàn bộ | 200 |
| PATCH | /students/7 | Sửa một phần | 200 |
| DELETE | /students/7 | Xoá | 204 |

Tránh kiểu `/getStudents`, `/students/delete/7`.

## 3. Mã trạng thái

| Nhóm | Ý nghĩa | Ví dụ |
|---|---|---|
| 2xx | Thành công | 200 OK, 201 Created, 204 No Content |
| 3xx | Chuyển hướng | 301, 302 |
| 4xx | Lỗi phía client | 400 dữ liệu sai, **401** chưa xác thực, **403** không có quyền, 404 không có |
| 5xx | Lỗi phía server | 500 |

## 4. Xác thực cơ bản

- **Xác thực (authentication)**: bạn là ai? → sai/thiếu thì **401**.
- **Phân quyền (authorization)**: bạn được làm gì? → không được phép thì **403**.

Hai cách phổ biến:

| Cách | Hoạt động |
|---|---|
| Session + cookie | Máy chủ lưu phiên, trình duyệt tự gửi cookie |
| JWT | Đăng nhập nhận token, gửi kèm mỗi request: `Authorization: Bearer <token>` |

```js
const res = await fetch("/api/me", {
  headers: { Authorization: `Bearer ${token}` },
});
if (res.status === 401) chuyenToiDangNhap();
```

Không đặt token trong URL (bị lưu lại ở lịch sử, nhật ký).

## 5. CORS

Trình duyệt chặn trang ở origin này gọi API ở origin khác (**khác giao thức, tên miền hoặc cổng**), trừ khi máy chủ API cho phép bằng header `Access-Control-Allow-Origin`. Sửa CORS ở **máy chủ**, không sửa ở frontend.

## Lỗi thường gặp

- Dùng GET để tạo/xoá dữ liệu.
- Trả 200 cho mọi trường hợp, kể cả lỗi.
- Nhầm 401 với 403.
- Cố sửa lỗi CORS bằng cách đổi code fetch.

## Tóm tắt

- Request: phương thức, URL, header, body. Response: mã, header, body.
- REST: danh từ + phương thức; GET đọc, POST tạo, PUT/PATCH sửa, DELETE xoá.
- 401 chưa xác thực, 403 không có quyền.
- JWT gửi qua header Authorization; CORS do máy chủ cấu hình.
