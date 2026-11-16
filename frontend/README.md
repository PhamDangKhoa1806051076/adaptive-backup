# Adaptive Edu — Frontend

Giao diện web của nền tảng học tập thích ứng: Vite + React + TypeScript (strict), Tailwind CSS v4,
React Router, TanStack Query và axios.

## Yêu cầu

- Node.js 20.19+ hoặc 22.12+ (yêu cầu của Vite 8) và npm
- Backend đang chạy (mặc định `http://localhost:8000`, xem `backend/`)

## Cài đặt và chạy

```bash
cd frontend
npm install
cp .env.example .env   # chỉnh VITE_API_URL nếu backend chạy ở địa chỉ khác
npm run dev            # http://localhost:5173
```

Backend phải cho phép origin của frontend qua biến `CORS_ORIGINS` (mặc định đã gồm
`http://localhost:5173` và `http://127.0.0.1:5173`).

## Các lệnh

| Lệnh              | Tác dụng                                  |
| ----------------- | ----------------------------------------- |
| `npm run dev`     | Chạy dev server có hot reload             |
| `npm run lint`    | Kiểm tra ESLint                           |
| `npm run build`   | Kiểm tra kiểu (tsc) và build ra `dist/`   |
| `npm run preview` | Chạy thử bản build                        |

## Cấu trúc thư mục `src/`

```
api/          axios client (gắn token, xử lý 401), các hàm gọi API, kiểu dữ liệu
auth/         AuthContext, useAuth, ProtectedRoute
components/ui Button, Input, Card, Alert, Spinner
layouts/      AuthLayout (trang đăng nhập/đăng ký), AppLayout (sau khi đăng nhập)
pages/        Login, Register, Home, NotFound
router.tsx    Khai báo route
main.tsx      Điểm khởi chạy: QueryClient, AuthProvider, RouterProvider
```

## Quy ước

- Component không gọi axios trực tiếp, chỉ dùng các hàm trong `src/api`.
- Dữ liệu từ server lấy qua TanStack Query; Context chỉ dùng cho trạng thái đăng nhập.
- Access token chỉ được đọc/ghi trong `src/api/client.ts`.
- Không dùng `any`; chỉ dùng class Tailwind để định dạng.
- Mọi màn hình có đủ trạng thái đang tải, lỗi và có dữ liệu; nội dung hiển thị bằng tiếng Việt.
- Tính năng chưa có API thì hiển thị dạng menu bị vô hiệu hoá.
