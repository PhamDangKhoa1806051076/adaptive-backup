Mỗi máy trên mạng IP cần một địa chỉ. Hiểu cách chia địa chỉ thành **phần mạng** và **phần host** là nền tảng để cấu hình, chia mạng con và xử lý sự cố.

## 1. Địa chỉ IPv4

- 32 bit, viết thành 4 số thập phân (octet) 0–255: `192.168.1.10`.
- Gồm **phần mạng** (các máy cùng mạng giống nhau) và **phần host** (riêng từng máy).
- **Subnet mask** cho biết ranh giới; viết gọn bằng **CIDR** `/n` (n bit đầu là phần mạng).

| CIDR | Mask | Số host dùng được |
|---|---|---|
| /8 | 255.0.0.0 | 16.777.214 |
| /16 | 255.255.0.0 | 65.534 |
| /24 | 255.255.255.0 | 254 |
| /25 | 255.255.255.128 | 126 |
| /26 | 255.255.255.192 | 62 |

Công thức: **số host = 2^(32 − n) − 2** (trừ địa chỉ mạng và broadcast).

## 2. Tính địa chỉ mạng và broadcast

Ví dụ `10.0.5.130/25`:

- /25 → octet cuối chia khối **128**: 0–127 và 128–255.
- 130 thuộc khối 128–255.
- **Địa chỉ mạng**: `10.0.5.128` (IP AND mask).
- **Broadcast**: `10.0.5.255` (phần host toàn bit 1).
- Host dùng được: `10.0.5.129` – `10.0.5.254`.

Mẹo: kích thước khối = 256 − (octet của mask). /26 → 256 − 192 = 64 → các khối 0, 64, 128, 192.

## 3. Địa chỉ riêng

| Dải | CIDR |
|---|---|
| 10.0.0.0 – 10.255.255.255 | 10.0.0.0/8 |
| 172.16.0.0 – 172.31.255.255 | 172.16.0.0/12 |
| 192.168.0.0 – 192.168.255.255 | 192.168.0.0/16 |

Dùng trong mạng nội bộ; ra Internet phải qua **NAT** ở router.

## 4. Default gateway và định tuyến

- Đích **cùng mạng** → gửi thẳng (tìm MAC bằng ARP).
- Đích **khác mạng** → gửi cho **default gateway** (router).
- Triệu chứng sai gateway: ping được máy trong LAN nhưng không ra Internet.

Router tra **bảng định tuyến** và chọn tuyến có **tiền tố khớp dài nhất**:

```
10.0.0.0/8     → R1
10.1.2.0/24    → R2
0.0.0.0/0      → ISP (tuyến mặc định)
```

Tới `10.1.2.9`: khớp cả /8 và /24 → chọn **/24 (R2)**. Tới `8.8.8.8`: chỉ khớp /0 → ra ISP.

## Lỗi thường gặp

- Quên trừ 2 khi tính số host.
- Nhầm /n là giá trị octet cuối.
- Nghĩ 172.32.x.x là địa chỉ riêng.
- Chọn tuyến theo thứ tự dòng thay vì độ dài tiền tố.

## Tóm tắt

- IPv4 32 bit; /n = số bit phần mạng.
- Host = 2^(32−n) − 2; mạng = IP AND mask.
- Khác mạng thì gửi qua gateway; router chọn tiền tố khớp dài nhất.
