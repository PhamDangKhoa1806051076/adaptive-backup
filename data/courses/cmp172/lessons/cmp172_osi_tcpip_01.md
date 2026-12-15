Gửi một tin nhắn qua mạng là chuỗi việc phức tạp: mã hóa ký tự, chia nhỏ, đánh địa chỉ, chọn đường, biến thành tín hiệu điện. Để quản lý, người ta **chia thành các tầng**, mỗi tầng lo một việc.

## 1. Mô hình OSI 7 tầng

| Tầng | Tên | Việc chính | Đơn vị | Ví dụ |
|---|---|---|---|---|
| 7 | Ứng dụng | Dịch vụ cho người dùng | data | HTTP, DNS, SMTP |
| 6 | Trình diễn | Định dạng, mã hóa, nén | data | TLS*, JPEG |
| 5 | Phiên | Mở, duy trì phiên | data | |
| 4 | Giao vận | Truyền giữa hai **ứng dụng**, cổng (port) | **segment** | TCP, UDP |
| 3 | Mạng | Địa chỉ **IP**, định tuyến | **packet** | IP, ICMP; **router** |
| 2 | Liên kết dữ liệu | Địa chỉ **MAC**, truyền trong LAN | **frame** | Ethernet; **switch** |
| 1 | Vật lý | Tín hiệu, dây, sóng | **bit** | cáp, hub |

Mẹo nhớ từ dưới lên: "**P**lease **D**o **N**ot **T**hrow **S**ausage **P**izza **A**way".

## 2. Mô hình TCP/IP 4 tầng

| TCP/IP | Tương ứng OSI |
|---|---|
| Ứng dụng | 5, 6, 7 |
| Giao vận | 4 |
| Internet | 3 |
| Truy cập mạng | 1, 2 |

OSI dùng để **giảng dạy và phân tích**; TCP/IP là mô hình **Internet thực sự chạy**.

## 3. Đóng gói dữ liệu

Ở máy gửi, dữ liệu đi **xuống**, mỗi tầng **thêm header**:

```
[ Dữ liệu HTTP ]
[ TCP | Dữ liệu ]                    ← segment (thêm cổng nguồn/đích)
[ IP | TCP | Dữ liệu ]               ← packet (thêm IP nguồn/đích)
[ MAC | IP | TCP | Dữ liệu | FCS ]   ← frame (thêm MAC)
0101100101...                        ← bit
```

Ở máy nhận, dữ liệu đi **lên**, mỗi tầng **gỡ header** của mình.

## 4. Ba loại địa chỉ

| Địa chỉ | Tầng | Phạm vi |
|---|---|---|
| MAC (`3C:52:82:...`) | 2 | Một chặng trong LAN |
| IP (`192.168.1.10`) | 3 | Đầu – cuối, xuyên các mạng |
| Port (`443`) | 4 | Ứng dụng nào trên máy |

Khi qua router, **MAC đổi theo từng chặng**, còn IP nguồn/đích giữ nguyên (trừ khi có NAT).

## Lỗi thường gặp

- Nhầm switch (tầng 2, MAC) với router (tầng 3, IP).
- Nhầm segment – packet – frame.
- Nghĩ đóng gói là mã hóa.

## Tóm tắt

- OSI 7 tầng, TCP/IP 4 tầng.
- MAC tầng 2, IP tầng 3, port tầng 4.
- Đi xuống thêm header, đi lên gỡ header.
