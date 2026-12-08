import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { getProjectProfile } from "@/shared/project-profile";
import "./globals.css";

export const metadata: Metadata = {
  title: "Quản lý hồ sơ phạt nguội",
  description: "Tra cứu vi phạm và theo dõi việc xử lý hồ sơ phạt nguội.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const v2 = getProjectProfile() === "v2";
  return (
    <html lang="vi">
      <body data-project-profile={v2 ? "v2" : undefined} className="flex min-h-dvh flex-col bg-canvas font-sans text-ink">
        <header className="border-b-2 border-accent bg-brand text-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
            {v2 ? (
              <Link href="/" className="group block rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-white/85 sm:text-xs">
                  Phòng CSGT - Công an TP. Hà Nội
                </span>
                <span className="block text-base font-bold tracking-tight text-white group-hover:underline sm:text-lg">
                  Cổng tra cứu và quản lý vi phạm giao thông
                </span>
              </Link>
            ) : (
              <Link href="/" className="inline-flex min-h-11 items-center rounded font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
                Quản lý hồ sơ phạt nguội
              </Link>
            )}
          </div>
        </header>
        {children}
        <footer className="border-t border-outline bg-surface text-xs text-muted sm:text-sm">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-4 sm:px-6">
            <p className="font-medium text-ink">Phòng CSGT - Công an TP. Hà Nội</p>
            <p className="tabular-nums">Số 86 Lý Thường Kiệt, phường Cửa Nam, quận Hoàn Kiếm, TP. Hà Nội · Điện thoại: 024.3942.4451</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
