Mọi trang web gồm ba lớp: **HTML** (cấu trúc), **CSS** (trình bày), **JavaScript** (hành vi). Bài này nói về hai lớp đầu.

## 1. HTML ngữ nghĩa

Dùng thẻ **nói đúng vai trò** của nội dung thay vì `<div>` cho mọi thứ:

```html
<header>Logo và tiêu đề</header>
<nav><a href="/">Trang chủ</a> <a href="/khoa-hoc">Khóa học</a></nav>
<main>
  <article>
    <h1>Bài viết</h1>
    <p>Nội dung...</p>
  </article>
</main>
<footer>© 2026</footer>
```

Lợi ích: trình đọc màn hình hiểu cấu trúc, máy tìm kiếm đánh giá tốt hơn, code dễ đọc. Nút bấm dùng `<button>`, không dùng `<div onclick>`.

## 2. Box Model

Mỗi phần tử là một hộp, từ trong ra ngoài:

```
margin → border → padding → content
```

| Lớp | Vai trò |
|---|---|
| content | Nội dung (chữ, ảnh) |
| padding | Khoảng đệm **trong** viền |
| border | Viền |
| margin | Khoảng cách **ngoài**, với phần tử khác |

Với `width: 200px; padding: 10px; border: 2px` và mặc định `content-box`, chiều rộng thật = 200 + 20 + 4 = **224px**. Đặt `box-sizing: border-box` thì width đã gồm padding và border:

```css
*, *::before, *::after { box-sizing: border-box; }
```

## 3. Flexbox

Bố cục một chiều (hàng hoặc cột):

```css
.thanh-menu {
  display: flex;
  flex-direction: row;          /* trục chính nằm ngang */
  justify-content: space-between; /* căn theo trục chính */
  align-items: center;          /* căn theo trục phụ (dọc) */
  gap: 16px;
}
```

| Thuộc tính | Căn theo |
|---|---|
| `justify-content` | Trục chính (row: ngang, column: dọc) |
| `align-items` | Trục phụ |

Căn giữa tuyệt đối: `display:flex; justify-content:center; align-items:center;`.

## 4. Responsive

Bước 1 – bắt buộc trong `<head>`:

```html
<meta name="viewport" content="width=device-width, initial-scale=1">
```

Bước 2 – media query:

```css
.luoi { display: flex; }
@media (max-width: 767px) {
  .luoi { flex-direction: column; }  /* điện thoại: xếp dọc */
  .sidebar { display: none; }
}
```

`max-width` = "từ mức này trở xuống", `min-width` = "từ mức này trở lên".

## Lỗi thường gặp

| Lỗi | Hậu quả |
|---|---|
| Quên thẻ viewport | Điện thoại hiển thị bản desktop thu nhỏ |
| Nhầm padding với margin | Khoảng cách sai chỗ, nền màu tràn |
| Nhầm justify-content với align-items | Căn sai trục |
| Nhầm max-width với min-width | Ẩn/hiện ngược màn hình |

## Tóm tắt

- Thẻ ngữ nghĩa: header, nav, main, article, footer, button.
- Box Model: content → padding → border → margin; dùng border-box.
- Flex: justify-content trục chính, align-items trục phụ.
- Responsive: viewport + media query.
