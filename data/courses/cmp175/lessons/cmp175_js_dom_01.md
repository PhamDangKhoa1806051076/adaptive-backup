JavaScript làm trang "sống": phản hồi khi người dùng bấm, gõ, và lấy dữ liệu từ máy chủ mà không tải lại trang.

## 1. DOM – cây phần tử của trang

Trình duyệt biến HTML thành cây đối tượng **DOM**. JavaScript đọc và sửa cây này:

```js
const tieuDe = document.querySelector("h1");     // phần tử đầu tiên khớp
const nut = document.getElementById("nut-gui");   // theo id
const the = document.querySelectorAll(".the");    // tất cả (NodeList)

tieuDe.textContent = "Xin chào";
nut.classList.add("dang-tai");
```

Bộ chọn giống CSS: `.lop`, `#id`, `the`.

## 2. Sự kiện

```js
function xuLy(event) {
  console.log("Đã bấm", event.target);
}
nut.addEventListener("click", xuLy);   // truyền HÀM, không gọi xuLy()
```

- Tên sự kiện không có "on": `click`, `input`, `submit`, `keydown`.
- Form mặc định gửi đi và **tải lại trang**. Muốn xử lý bằng JS:

```js
form.addEventListener("submit", (e) => {
  e.preventDefault();
  // đọc dữ liệu, gọi API...
});
```

- Script trong `<head>` chạy **trước** khi body có phần tử → `querySelector` trả `null`. Đặt script cuối body hoặc dùng `<script defer>`.

## 3. Bất đồng bộ

Gọi mạng mất thời gian; JavaScript không đứng chờ mà chạy tiếp, kết quả đến sau dưới dạng **Promise**.

```js
async function taiSinhVien() {
  try {
    const res = await fetch("/api/students");   // chờ phản hồi
    if (!res.ok) throw new Error("HTTP " + res.status);
    const ds = await res.json();                // chờ đọc JSON
    hienThi(ds);
  } catch (err) {
    console.error(err);
  }
}
```

- Quên `await` → biến nhận **Promise**, không phải dữ liệu.
- `fetch` **không** báo lỗi với mã 404/500; phải tự kiểm tra `res.ok`.

## 4. Thứ tự chạy

```js
console.log("A");
setTimeout(() => console.log("B"), 0);
Promise.resolve().then(() => console.log("C"));
console.log("D");
// A, D, C, B
```

Mã đồng bộ → microtask (Promise) → macrotask (setTimeout, sự kiện).

## Lỗi thường gặp

| Lỗi | Dấu hiệu |
|---|---|
| `addEventListener("click", xuLy())` | Hàm chạy ngay khi tải trang, bấm không có tác dụng |
| Quên `preventDefault` ở form | Trang tải lại |
| Quên `await` | In ra `Promise {<pending>}` |
| Script chạy trước DOM | `Cannot read properties of null` |

## Tóm tắt

- querySelector chọn phần tử; textContent, classList để sửa.
- addEventListener nhận tham chiếu hàm.
- async/await + fetch; nhớ `await res.json()` và kiểm tra `res.ok`.
