Ở môn Nhập môn CSDL (COS135) bạn đã viết SQL trên bảng có sẵn. Môn này hỏi câu ngược lại: **bảng nên được thiết kế thế nào** để dữ liệu không dư thừa, không mâu thuẫn.

## 1. Mô hình thực thể – liên kết (ERD)

- **Thực thể**: đối tượng cần lưu (SINH_VIEN, LOP, MON_HOC).
- **Thuộc tính**: thông tin của thực thể (ho_ten, ngay_sinh). **Khóa chính** xác định duy nhất một dòng.
- **Liên kết** và **lực lượng**:

| Lực lượng | Ví dụ | Cách chuyển sang bảng |
|---|---|---|
| 1-1 | SINH_VIEN – THE_SV | Khóa ngoại UNIQUE ở một phía |
| 1-n | LOP – SINH_VIEN | Khóa ngoại `ma_lop` đặt ở phía **nhiều** (SINH_VIEN) |
| n-n | SINH_VIEN – MON_HOC | Bảng trung gian DANG_KY(ma_sv, ma_mon, diem) |

## 2. Phụ thuộc hàm

`A → B` nghĩa là biết A thì xác định được duy nhất B. Ví dụ `ma_mon → ten_mon`, `ma_nv → ma_phong`.

## 3. Ba dạng chuẩn

**1NF – giá trị nguyên tố**: mỗi ô chỉ một giá trị.

| Vi phạm | Sửa |
|---|---|
| `so_dt = "0901..., 0912..."` | Bảng SO_DT(ma_kh, so_dt), mỗi số một dòng |

**2NF – không phụ thuộc bộ phận**: đạt 1NF và mọi thuộc tính không khóa phụ thuộc vào **toàn bộ** khóa (chỉ cần xét khi khóa có nhiều cột).

```
DANG_KY(ma_sv, ma_mon, ten_mon, diem)    khóa: (ma_sv, ma_mon)
ten_mon chỉ phụ thuộc ma_mon  → vi phạm 2NF
Tách: MON_HOC(ma_mon, ten_mon) + DANG_KY(ma_sv, ma_mon, diem)
```

**3NF – không phụ thuộc bắc cầu**: đạt 2NF và thuộc tính không khóa không phụ thuộc vào thuộc tính không khóa khác.

```
NHAN_VIEN(ma_nv, ten, ma_phong, ten_phong)
ma_nv → ma_phong → ten_phong   (bắc cầu) → vi phạm 3NF
Tách: PHONG(ma_phong, ten_phong) + NHAN_VIEN(ma_nv, ten, ma_phong)
```

Mẹo nhớ: mọi cột phụ thuộc vào "**khóa, toàn bộ khóa, và không gì ngoài khóa**".

## 4. Vì sao phải chuẩn hóa: các dị thường

| Dị thường | Ví dụ với NHAN_VIEN chưa tách |
|---|---|
| Cập nhật | Đổi tên phòng phải sửa mọi nhân viên của phòng; sót một dòng là mâu thuẫn |
| Thêm | Không thêm được phòng mới khi chưa có nhân viên |
| Xoá | Xoá nhân viên cuối cùng của phòng là mất luôn tên phòng |

## Lỗi thường gặp

- Đặt khóa ngoại 1-n ở phía "một" (chứa danh sách mã ở một ô → vi phạm 1NF).
- Nhầm 2NF (phụ thuộc vào **một phần khóa**) với 3NF (phụ thuộc **bắc cầu** qua cột không khóa).
- Nghĩ khóa ghép là vi phạm chuẩn.

## Tóm tắt

- ERD: thực thể, thuộc tính, liên kết 1-1 / 1-n / n-n.
- 1NF nguyên tố; 2NF bỏ phụ thuộc bộ phận; 3NF bỏ phụ thuộc bắc cầu.
- Chuẩn hóa để tránh dư thừa và dị thường thêm, sửa, xoá.
