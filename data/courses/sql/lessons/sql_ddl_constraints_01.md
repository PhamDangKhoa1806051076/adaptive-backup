Nhóm lệnh **DDL (Data Definition Language)** định nghĩa và thay đổi cấu trúc cơ sở dữ liệu (`CREATE TABLE`, `ALTER TABLE`, `DROP TABLE`, `CREATE INDEX`). Thiết kế kiểu dữ liệu và ràng buộc (constraints) đúng ngay từ đầu giúp database tự chặn dữ liệu rác thay vì phụ thuộc hoàn toàn vào code ứng dụng.

## 1. Tạo bảng và các kiểu dữ liệu chuẩn trong PostgreSQL

```sql
CREATE TABLE products (
  product_id  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku         VARCHAR(30) NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  price       NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  in_stock    BOOLEAN NOT NULL DEFAULT TRUE,
  category_id INTEGER REFERENCES categories(category_id) ON DELETE RESTRICT,
  created_at  DATE NOT NULL DEFAULT CURRENT_DATE
);
```

| Kiểu dữ liệu PostgreSQL | Dùng khi | Lưu ý |
|---|---|---|
| `INTEGER` / `BIGINT` | Số nguyên (ID, số lượng) | `BIGINT` cho nhật ký lớn |
| `NUMERIC(p, s)` | Tiền tệ, số thập phân cần **chính xác tuyệt đối** | Tránh dùng `FLOAT`/`DOUBLE` cho tiền vì sai số nhị phân |
| `VARCHAR(n)` / `TEXT` | Chuỗi ký tự | PostgreSQL xử lý `TEXT` nhanh ngang `VARCHAR(n)` |
| `DATE` / `TIMESTAMPTZ` | Ngày / ngày giờ kèm múi giờ | Nên dùng `TIMESTAMPTZ` cho hệ thống nhiều múi giờ |
| `BOOLEAN` | Đúng/sai (`TRUE`, `FALSE`) | Không cần lưu bằng số `0/1` |

## 2. Sáu ràng buộc toàn vẹn (Constraints) cốt lõi

| Ràng buộc | Quy tắc | Cho phép `NULL`? |
|---|---|---|
| **`PRIMARY KEY`** | Định danh duy nhất mỗi dòng (`UNIQUE` + `NOT NULL`). Mỗi bảng chỉ có **một** khóa chính (có thể gồm nhiều cột ghép lại) | **Không** |
| **`FOREIGN KEY`** (`REFERENCES`) | Giá trị phải tồn tại ở khóa chính/UNIQUE bảng cha (hoặc là `NULL` nếu cột cho phép) | Có (trừ khi thêm `NOT NULL`) |
| **`UNIQUE`** | Không có hai dòng trùng giá trị (PostgreSQL coi các giá trị `NULL` là khác nhau nên mặc định cho phép nhiều `NULL`) | Có |
| **`NOT NULL`** | Bắt buộc có giá trị, cấm `NULL` | **Không** |
| **`CHECK (...)`** | Giá trị phải thỏa biểu thức logic (vd `CHECK (salary > 0)`) | Có (biểu thức ra `UNKNOWN` vẫn qua) |
| **`DEFAULT`** | Giá trị tự điền khi `INSERT` không truyền cột đó | — |

## 3. Hành vi khi xóa bản ghi cha ở Khóa ngoại (`ON DELETE`)

Khi bảng `orders` có khóa ngoại `cust_id REFERENCES customers(cust_id)` và ta xóa một khách hàng đã có đơn hàng:
- **`ON DELETE RESTRICT`** *(hoặc `NO ACTION` — mặc định)*: **chặn không cho xóa** khách hàng khi vẫn còn đơn hàng tham chiếu.
- **`ON DELETE CASCADE`**: tự động **xóa luôn** mọi đơn hàng của khách hàng đó.
- **`ON DELETE SET NULL`**: giữ lại đơn hàng nhưng đặt cột `cust_id` về `NULL`.

## 4. Thay đổi và xóa bảng: `ALTER TABLE`, `DROP TABLE`

```sql
ALTER TABLE products ADD COLUMN discount NUMERIC(5, 2) DEFAULT 0;
ALTER TABLE products RENAME COLUMN name TO product_name;
ALTER TABLE products DROP COLUMN discount;
DROP TABLE IF EXISTS temp_import;
```

## 5. Chỉ mục (`CREATE INDEX`): tăng tốc truy vấn và đánh đổi

```sql
CREATE INDEX idx_orders_cust_date ON orders (cust_id, order_date);
```

- **Tác dụng:** giúp database tìm nhanh các dòng trong `WHERE`, `JOIN`, `ORDER BY` (thường dùng cấu trúc **B-Tree**) mà không phải quét toàn bộ bảng (Full Table Scan).
- **Lưu ý quan trọng:**
  - PostgreSQL **tự động tạo index** cho cột `PRIMARY KEY` và `UNIQUE`, nhưng **KHÔNG tự tạo index cho `FOREIGN KEY`** — vì vậy thường nên chủ động đánh index cho cột khóa ngoại hay `JOIN`.
  - **Đánh đổi:** tạo quá nhiều index làm **tốn dung lượng đĩa** và làm **chậm các lệnh ghi (`INSERT`, `UPDATE`, `DELETE`)** vì mỗi lần thay đổi dữ liệu đều phải cập nhật lại mọi index liên quan.
  - Với index ghép `(cust_id, order_date)`, truy vấn lọc theo `cust_id` (hoặc cả hai) dùng được index hiệu quả nhất theo quy tắc cột dẫn đầu bên trái.

## 6. Tóm tắt

1. Dùng `NUMERIC` cho tiền tệ, `PRIMARY KEY` = `UNIQUE` + `NOT NULL`, và chọn `ON DELETE RESTRICT/CASCADE/SET NULL` phù hợp nghiệp vụ.
2. `CHECK` kiểm tra miền giá trị, `DEFAULT` cung cấp giá trị mặc định.
3. Index tăng tốc đọc/lọc nhưng làm tốn thêm chi phí khi ghi — chỉ đánh index trên các cột thực sự hay lọc, sắp xếp hoặc nối bảng (`FOREIGN KEY`).
