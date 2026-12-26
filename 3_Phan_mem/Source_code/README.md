# Hệ thống Quản lý Phạt nguội — Phòng CSGT - Công an TP. Hà Nội

Ứng dụng web quản lý xử phạt vi phạm giao thông qua hình ảnh (phạt nguội), xây dựng bằng **Next.js (React + TypeScript)** và **PostgreSQL (Prisma)**, gồm hai luồng sử dụng tách biệt:

1. **Luồng Người dân (tra cứu công khai, không cần đăng nhập)** tại `/` và `/tra-cuu`:
   - Chọn loại phương tiện (**Ô tô**, **Xe mô tô, xe gắn máy**, **Xe máy điện**) và nhập biển kiểm soát (hỗ trợ có hoặc không có dấu chấm/gạch nối, không phân biệt hoa/thường).
   - Tra cứu thông tin vi phạm công khai (biển kiểm soát, màu biển, thời gian, địa điểm, hành vi, trạng thái xử lý, số thông báo, đơn vị phát hiện và nơi giải quyết) hoặc nhận kết quả **Không phát hiện vi phạm**.
2. **Luồng Cán bộ (nghiệp vụ nội bộ)** tại `/login` và `/quan-ly`:
   - Tổng quan công việc (`/quan-ly/tong-quan`), tiếp nhận bản ghi vi phạm (`/quan-ly/du-lieu-vi-pham`) và xác minh chứng cứ (`/quan-ly/xac-minh`).
   - Quản lý trọn vòng đời hồ sơ (`/quan-ly/ho-so`): lập hồ sơ, duyệt, phát hành và gửi thông báo (`TB-HN-…`), ghi nhận liên hệ (`LH-HN-…`), lập biên bản (`BB-HN-…`), ban hành quyết định (`QD-HN-…`), ghi nhận và xác nhận nộp phạt (`BL-HN-…`), đóng hồ sơ.
   - Thống kê hồ sơ theo trạng thái xử lý (`/quan-ly/thong-ke`).

---

## Yêu cầu môi trường (Windows)

- **Hệ điều hành:** Windows 10 / 11 (phân vùng **NTFS**).
- **PowerShell:** Windows PowerShell có sẵn (`powershell.exe`) hoặc PowerShell 7 (`pwsh`).
- **Git:** để tải mã nguồn bằng `git clone` (hoặc tải file ZIP từ GitHub).
- **Node.js:** phiên bản **26.x (x64)** kèm **npm** (`npm 11.x`, kiểm tra bằng `node -v` và `npm -v`).
- **PostgreSQL:** phiên bản **16 trở lên (x64)**, khuyến nghị **PostgreSQL 18 (x64)** đã cài trên máy (cần bộ công cụ `initdb.exe`, `pg_ctl.exe`, `psql.exe`).
- **Cổng mạng nội bộ:** hai cổng `4364` (Web) và `55464` (PostgreSQL) đang trống.

> **Lưu ý cài đặt:** Nên clone dự án vào thư mục đường dẫn ngắn, **không dấu tiếng Việt, không khoảng trắng** trên phân vùng NTFS (ví dụ `C:\PTTKHT`) và mở PowerShell bằng **tài khoản người dùng thường** (không chọn *Run as administrator*).

---

## Biến môi trường (`.env` / `DATABASE_URL`)

Tệp `.env.example` mô tả các biến môi trường chính của ứng dụng:

- `QLPN_PROFILE=v2`
- `QLPN_V2_DATASET=realistic`
- `AUTH_ORIGIN=http://127.0.0.1:4364`
- `DATABASE_URL=postgresql://qlpn_v24_app:<mật-khẩu-tự-sinh>@127.0.0.1:55464/quanlyphatnguoi_v24?schema=public`

Khi dựng chạy bằng `scripts/v2.ps1` bên dưới, bạn **không cần tự tạo tệp `.env` hay tự tạo database thủ công**. Script sẽ tự khởi tạo một cụm PostgreSQL cục bộ độc lập trong `.local/v24/pgdata` trên cổng `55464` (không ảnh hưởng database PostgreSQL sẵn có trên máy), tự sinh thông tin đăng nhập DB bảo mật cục bộ và nạp đầy đủ biến môi trường cho từng bước migrate, seed, build và chạy web.

---

## Hướng dẫn cài đặt, dựng chạy và dừng hệ thống trên máy sạch

Mở **PowerShell** (không cần quyền Administrator) và thực hiện lần lượt các bước sau:

### Bước 1. Tải mã nguồn và cài đặt thư viện

```powershell
git clone https://github.com/khanhduy156ka/PTTKHT.git
cd PTTKHT
npm ci
```

### Bước 2. Khởi tạo PostgreSQL cục bộ, chạy đủ 23 migration và tài khoản nền

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Init
```

Bước này tự tạo thư mục runtime `.local/v24/`, khởi tạo cụm PostgreSQL trên cổng `55464`, chạy toàn bộ **23 migration** trong `prisma/migrations/` và nạp danh mục nền.

### Bước 3. Nạp dữ liệu Hà Nội (52 hồ sơ và 52 ảnh chứng cứ HD 1280×720)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action DemoData
```

Lệnh này nạp 5 tài khoản cán bộ (`canbo1`..`canbo5`), 52 hồ sơ vi phạm tại Hà Nội đủ các trạng thái vòng đời và tự sinh 52 ảnh chứng cứ PNG kích thước `1280×720` lưu cục bộ trong `.local/v24/site/.local/uploads-v24/`.

### Bước 4. Build ứng dụng

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Build
```

### Bước 5. Khởi chạy hệ thống

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Start
```

Khi màn hình hiển thị `PASS http://127.0.0.1:4364`, hệ thống đã sẵn sàng.

Kiểm tra trạng thái PostgreSQL, số migration và dịch vụ web bất cứ lúc nào:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Status
```

Xem lại thông tin đăng nhập cán bộ hiện hành:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Accounts
```

### Bước 6. Dừng sạch hệ thống

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Stop
```

Lệnh `Stop` tắt cả web server (cổng `4364`) và cụm PostgreSQL cục bộ (cổng `55464`), đồng thời **giữ nguyên toàn bộ dữ liệu** trong `.local/v24/`. Từ lần sử dụng thứ hai trở đi, chỉ cần chạy lại **Bước 5 (`-Action Start`)**.

---

## Đường dẫn truy cập và dữ liệu kiểm thử nhanh

### Các đường dẫn chính

| Đường dẫn | Mục đích |
| --- | --- |
| `http://127.0.0.1:4364/` | Trang chủ — Cổng tra cứu công khai cho người dân |
| `http://127.0.0.1:4364/tra-cuu` | Trang tra cứu công khai theo biển kiểm soát |
| `http://127.0.0.1:4364/login` | Trang đăng nhập dành cho cán bộ |
| `http://127.0.0.1:4364/quan-ly` | Cổng nghiệp vụ cán bộ (tự chuyển tới `/quan-ly/tong-quan` sau khi đăng nhập) |

### Tài khoản cán bộ

Đăng nhập tại `http://127.0.0.1:4364/login`:

| Tên đăng nhập | Họ tên hiển thị | Mật khẩu |
| --- | --- | --- |
| `canbo1` | Nguyễn An Khôi | `123456` |
| `canbo2` | Lê Thanh Vân | `123456` |
| `canbo3` | Phạm Đức Huy | `123456` |
| `canbo4` | Vũ Mai Phương | `123456` |
| `canbo5` | Đỗ Minh Khang | `123456` |

### Biển kiểm soát kiểm thử mẫu

Nhập tại `/` hoặc `/tra-cuu` (hoặc tìm kiếm trong `/quan-ly/ho-so`):

| Biển kiểm soát | Loại phương tiện | Kết quả kiểm thử nhanh |
| --- | --- | --- |
| `30K-482.19` | Ô tô | Có nhiều hồ sơ đang xử lý / chờ liên hệ (có thể nhập `30k48219`) |
| `29E-417.83` | Ô tô | Có hồ sơ đang xử lý / chờ liên hệ |
| `15G1-308.55` | Xe mô tô, xe gắn máy | Xe mô tô có vi phạm |
| `15MĐ1-204.68` | Xe máy điện | Xe máy điện có vi phạm (nhập có dấu hoặc `15md120468`) |
| `15A-846.29` | Ô tô | Đang chờ chấp hành quyết định — vào `/quan-ly/ho-so` → tab Giải quyết để kiểm thử ghi nhận nộp phạt (`BL-HN-…`), xác nhận nộp phạt và đóng hồ sơ |
| `30G-591.47` | Ô tô | Đã xử phạt · Hoàn tất chấp hành (hồ sơ đã đóng trọn quy trình) |
| `30A-991.28` | Ô tô | Phương tiện sạch — hiển thị **Không phát hiện vi phạm** |

---

## Xử lý các lỗi thường gặp trên Windows

- **Lỗi `ExecutionPolicy` khi chạy `.ps1` (`running scripts is disabled on this system`):**
  Luôn gọi thông qua `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 ...` đúng như hướng dẫn ở trên thay vì gõ trực tiếp `.\scripts\v2.ps1`.
- **Lỗi `initdb thất bại. Xem initdb.log`:**
  1. Kiểm tra bạn có đang mở PowerShell bằng **Run as administrator** không — PostgreSQL trên Windows cấm chạy `initdb.exe` bằng quyền Administrator; hãy mở cửa sổ PowerShell thường.
  2. Kiểm tra đường dẫn thư mục dự án không chứa dấu tiếng Việt.
  3. Nếu lần `Init` trước bị dừng giữa chừng làm tồn đọng thư mục `.local\v24\pgdata`, xóa thư mục `.local\v24` rồi chạy lại bước **2 (`-Action Init`)**:
     ```powershell
     Remove-Item -LiteralPath .\.local\v24 -Recurse -Force
     ```
- **Lỗi không tìm thấy PostgreSQL hoặc Node.js:**
  Script tự dò `pg_ctl.exe` trong `PATH` và `C:\Program Files\PostgreSQL\<phiên-bản>\bin`. Nếu bạn cài ở thư mục khác, truyền thêm `-PostgresBin` và/hoặc `-NodeDirectory` vào các lệnh `v2.ps1`, ví dụ:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Init -PostgresBin "C:\PostgreSQL\18\bin"
  ```
- **Lỗi trùng cổng `4364` hoặc `55464` (`Cổng ... đã được sử dụng` / `đã có listener`):**
  Thử dừng cụm cũ trước bằng `-Action Stop`. Nếu vẫn còn tiến trình khác giữ cổng, kiểm tra PID đang lắng nghe bằng lệnh:
  ```powershell
  netstat -ano -p tcp | Select-String ":4364|:55464"
  ```
  Sau đó dừng ứng dụng đang chiếm cổng rồi chạy lại.
- **Không chạy `npm run db:migrate` hay `npm run dev` trực tiếp ở thư mục gốc:**
  Các script `npm` trong `package.json` không tự khởi tạo cụm PostgreSQL cục bộ `55464` và không tự ánh xạ 3 migration khóa đích trong `.local/v24/site/`. Hãy luôn thao tác qua `scripts/v2.ps1`.
- **Lỗi tạo Junction `node_modules`:**
  Đảm bảo mã nguồn nằm trên ổ đĩa cục bộ định dạng **NTFS** (không chạy trực tiếp trên USB FAT32/exFAT hoặc thư mục mạng).
