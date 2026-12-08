# Hệ thống Quản lý Phạt nguội — Phòng CSGT - Công an TP. Hà Nội

> **Lưu ý học thuật:** Đây là hệ thống **mô phỏng phục vụ đồ án môn Phân tích Thiết kế Hệ thống (PTTKHT)**. Toàn bộ tài khoản, biển kiểm soát, hồ sơ vi phạm, đơn vị xử lý, chứng cứ và giao dịch nộp phạt trong hệ thống đều là **dữ liệu giả lập**, không kết nối cơ sở dữ liệu nhà nước hay cổng thanh toán thật.

## Tính năng chính

1. **Cổng tra cứu công khai (không cần đăng nhập)** tại `http://127.0.0.1:4364/` (hoặc `/tra-cuu`, `/nguoi-dan`):
   - Chọn loại phương tiện (**Ô tô**, **Xe mô tô, xe gắn máy**, **Xe máy điện**) và nhập biển kiểm soát (hỗ trợ cả dạng có dấu chấm/gạch nối hoặc viết liền, không phân biệt hoa/thường).
   - Hiển thị thông tin vi phạm công khai (biển kiểm soát, màu biển, thời gian, địa điểm, hành vi, trạng thái xử lý, số thông báo, đơn vị phát hiện và nơi giải quyết kèm địa chỉ/SĐT giả lập) hoặc xác nhận **Không phát hiện vi phạm**.
2. **Cổng nghiệp vụ cán bộ** tại `http://127.0.0.1:4364/login`:
   - Tổng quan công việc cần xử lý, tiếp nhận & xác minh bản ghi vi phạm (`/quan-ly/xac-minh`).
   - Quản lý vòng đời hồ sơ xử phạt: lập hồ sơ, duyệt, phát hành & gửi thông báo (`TB-HN-…`), ghi nhận liên hệ (`LH-HN-…`), biên bản (`BB-HN-…`), ban hành quyết định (`QD-HN-…`), ghi nhận & xác nhận nộp phạt (`BL-HN-…`), đóng hồ sơ.
   - Thống kê hồ sơ theo trạng thái vòng đời.

---

## Yêu cầu môi trường (Windows)

- **Windows 10 / 11** kèm PowerShell có sẵn (`powershell.exe` hoặc PowerShell 7 `pwsh`).
- **Node.js 26.x (x64)** kèm `npm` (kiểm tra bằng `node -v`).
- **PostgreSQL 18 (x64)** đã cài trên máy (chỉ cần bộ binary có `initdb.exe`, `pg_ctl.exe`, `psql.exe`). Script tự khởi tạo một cụm PostgreSQL cục bộ độc lập trong `.local/v24/pgdata` trên cổng `55464`, **không ảnh hưởng** đến database PostgreSQL mặc định trên máy của bạn.
- Hai cổng nội bộ `4364` (Web) và `55464` (PostgreSQL) đang trống.

---

## Hướng dẫn cài đặt, khởi chạy và tắt hệ thống

Mở **PowerShell** tại thư mục gốc của dự án (thư mục chứa `package.json`), chạy lần lượt từng lệnh sau:

### 1. Cài đặt thư viện

```powershell
npm ci
```

### 2. Khởi tạo cơ sở dữ liệu cục bộ (23 migration + tài khoản nền)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Init
```

> **Ghi chú:** Script tự tìm PostgreSQL trong `PATH` hoặc `C:\Program Files\PostgreSQL\*\bin`. Nếu bạn cài PostgreSQL ở thư mục khác, thêm tham số `-PostgresBin "<đường dẫn tới thư mục bin>"` vào các lệnh `v2.ps1` bên dưới.

### 3. Nạp 52 hồ sơ mẫu Hà Nội (kèm chứng cứ và đủ các trạng thái)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action DemoData
```

### 4. Build ứng dụng

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Build
```

### 5. Khởi chạy hệ thống

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Start
```

Khi màn hình hiện `PASS http://127.0.0.1:4364`, mở trình duyệt tại:
- **Tra cứu công khai:** `http://127.0.0.1:4364`
- **Đăng nhập cán bộ:** `http://127.0.0.1:4364/login`

Kiểm tra trạng thái hệ thống bất cứ lúc nào:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Status
```

### 6. Tắt sạch hệ thống sau khi dùng xong

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Stop
```

Lệnh `Stop` sẽ dừng cả web server (cổng `4364`) và cụm PostgreSQL cục bộ (cổng `55464`), đồng thời **giữ nguyên toàn bộ dữ liệu** trong `.local/v24/`. Từ lần dùng thứ hai trở đi, bạn chỉ cần chạy lại bước **5 (`-Action Start`)**.

---

## Tài khoản cán bộ dùng thử

Đăng nhập tại `http://127.0.0.1:4364/login`:

| Tên đăng nhập | Họ tên hiển thị (giả lập) | Mật khẩu |
| --- | --- | --- |
| `canbo1` | Nguyễn An Khôi | `123456` |
| `canbo2` | Lê Thanh Vân | `123456` |
| `canbo3` | Phạm Đức Huy | `123456` |
| `canbo4` | Vũ Mai Phương | `123456` |
| `canbo5` | Đỗ Minh Khang | `123456` |

---

## Bộ biển số mẫu để trải nghiệm

Nhập tại trang tra cứu công khai (`http://127.0.0.1:4364/`) hoặc tìm trong cổng cán bộ:

| Biển kiểm soát | Loại phương tiện | Tình huống mẫu |
| --- | --- | --- |
| `30K-482.19` | Ô tô | Có nhiều hồ sơ vi phạm đang xử lý / chờ liên hệ (có thể gõ `30k48219`) |
| `29E-417.83` | Ô tô | Có hồ sơ vi phạm đang xử lý / chờ liên hệ |
| `15G1-308.55` | Xe mô tô, xe gắn máy | Xe mô tô có vi phạm |
| `15MĐ1-204.68` | Xe máy điện | Xe máy điện có vi phạm (nhập có dấu hoặc `15md120468`) |
| `15A-846.29` | Ô tô | **Đang chờ chấp hành quyết định** — vào cổng cán bộ → Hồ sơ → tab Giải quyết để thử **Ghi nhận nộp phạt** (`BL-HN-…`), **Xác nhận nộp phạt** và **Đóng hồ sơ** |
| `30G-591.47` | Ô tô | **Đã xử phạt · Hoàn tất chấp hành** (hồ sơ đã khép kín toàn bộ quy trình) |
| `30A-991.28` | Ô tô | Phương tiện sạch — hiển thị xác nhận **Không phát hiện vi phạm** |
