# Bài Tập Lớn Phân Tích và Thiết Kế Hệ Thống Thông Tin

**Đề tài:** Phân tích và thiết kế hệ thống Quản lý phạt nguội của Bộ Công an (minh họa tại Phòng CSGT — Công an TP. Hà Nội)  
**Giảng viên hướng dẫn:** GV. Bùi Văn Công  

## Cấu trúc thư mục nộp bài

```text
├── 1_Bao_cao/                  # Báo cáo bản Word (.docx)
├── 2_Nguon_hinh_ve/            # 30 sơ đồ UML & ERD gốc định dạng .drawio (+ 1 file gộp 30 tab)
│   ├── Chuong_2/               # Hình 2.1 → 2.2
│   ├── Chuong_3/               # Hình 3.1 → 3.10
│   ├── Chuong_4/               # Hình 4.1 → 4.8
│   ├── Chuong_5/               # Hình 5.1 → 5.10
│   └── Tong_hop_30_so_do_PTTKHT.drawio
└── 3_Phan_mem/                 # Phần mềm minh họa (Next.js 16 + Prisma 7 + PostgreSQL)
    ├── Source_code/            # Mã nguồn đầy đủ + hướng dẫn cài đặt, dựng chạy (README.md)
    └── Database/               # schema_full.sql, schema.prisma, 23 migrations/, seed/
```

## Hướng dẫn nhanh
- **Mở sơ đồ gốc:** Kéo thả file `.drawio` trong `2_Nguon_hinh_ve/` vào https://app.diagrams.net hoặc mở bằng Draw.io Desktop.
- **Xem cơ sở dữ liệu:** Mở `3_Phan_mem/Database/schema_full.sql` (gộp đủ 23 migration SQL, 57 bảng, 30 enum) hoặc `schema.prisma`.
- **Chạy phần mềm:** Xem hướng dẫn chi tiết trong `3_Phan_mem/Source_code/README.md`.
