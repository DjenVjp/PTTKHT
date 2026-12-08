"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoutButton } from "../auth/logout-button";

const sections = [
  { href: "/quan-ly/tong-quan", label: "Tổng quan" },
  { href: "/quan-ly/du-lieu-vi-pham", label: "Tiếp nhận" },
  { href: "/quan-ly/xac-minh", label: "Xác minh" },
  { href: "/quan-ly/ho-so", label: "Hồ sơ" },
  { href: "/quan-ly/thong-ke", label: "Thống kê" },
];

export function V2Navigation({ name }: { name: string }) {
  const pathname = usePathname();
  return <div className="border-b border-outline bg-surface">
    <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 px-4 py-2 sm:px-6">
      <nav className="flex flex-wrap gap-x-1" aria-label="Quy trình cán bộ">
        {sections.map(({ href, label }) => {
          const current = pathname === href || pathname.startsWith(href + "/");
          return <Link key={href} href={href} aria-current={current ? "page" : undefined}
            className={"inline-flex min-h-11 touch-manipulation items-center rounded px-2 font-semibold hover:bg-canvas focus-visible:outline-2 focus-visible:outline-action sm:px-3 " +
              (current ? "text-action underline decoration-2 underline-offset-4" : "text-ink")}>
            {label}
          </Link>;
        })}
      </nav>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 text-sm">
        <span className="wrap-anywhere text-muted">{name}</span>
        <LogoutButton />
      </div>
    </div>
  </div>;
}
