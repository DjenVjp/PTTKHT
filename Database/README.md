# Cơ Sở Dữ Liệu — Hệ Thống Quản Lý Phạt Nguội (PostgreSQL 16–18 + Prisma 7)

Thư mục này tổng hợp đầy đủ thiết kế và kịch bản khởi tạo cơ sở dữ liệu của hệ thống:

- `schema_full.sql`: Tệp SQL tổng hợp toàn bộ **23 bản di trú (migrations)** theo đúng thứ tự thời gian — có thể mở đọc trực tiếp hoặc nạp thẳng vào PostgreSQL (`psql -d <db> -f schema_full.sql`).
- `schema.prisma`: Định nghĩa lược đồ ORM gồm **57 bảng (models)** và **30 kiểu liệt kê (enums)**.
- `migrations/`: Chi tiết từng thư mục migration SQL độc lập (23 bản di trú).
- `seed/`: Mã nguồn nạp dữ liệu kiểm thử mẫu tại Hà Nội (5 tài khoản cán bộ `canbo1`–`canbo5`, 52 hồ sơ vi phạm đủ vòng đời trạng thái và sinh 52 ảnh chứng cứ HD `1280x720`).

## Khởi tạo nhanh toàn bộ Database + dữ liệu mẫu (Windows)
Chạy từ thư mục gốc dự án theo hướng dẫn trong `README.md`:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action Init
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v2.ps1 -Dataset Realistic -Action DemoData
```
