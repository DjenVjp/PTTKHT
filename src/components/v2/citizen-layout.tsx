import type { ReactNode } from "react";
import Link from "next/link";
import { formatVietnamDateTime } from "@/shared/vietnam-time";
import { LogoutButton } from "../auth/logout-button";

const interactiveLink = "inline-flex min-h-11 touch-manipulation items-center rounded px-1 font-semibold hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";
export const citizenLink = interactiveLink + " text-action underline underline-offset-2";
export const panel = "min-w-0 space-y-3 rounded-lg border border-outline bg-surface p-4 sm:p-6";
export const citizenDate = { format: (date: Date) => formatVietnamDateTime(date) };
export const citizenMoney = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

const sections = [
  { href: "/nguoi-dan", label: "Tra cứu" },
  { href: "/nguoi-dan/vi-pham?history=1", label: "Lịch sử chấp hành" },
  { href: "/nguoi-dan/tai-khoan", label: "Tài khoản" },
];

export function CitizenLayout({ current, name, children }: { current: "lookup" | "history" | "account"; name: string; children: ReactNode }) {
  const selected = { lookup: sections[0].href, history: sections[1].href, account: sections[2].href }[current];
  return <>
    <a href="#noi-dung" className="sr-only focus:not-sr-only focus:m-3 focus:w-fit focus:rounded focus:bg-surface focus:p-2 focus:outline-2">Bỏ qua điều hướng</a>
    <div className="border-b border-outline bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 px-4 py-2 sm:px-6">
        <nav className="flex flex-wrap gap-x-2 text-sm sm:text-base" aria-label="Khu vực người dân">
          {sections.map(({ href, label }) => <Link key={href} href={href} aria-current={href === selected ? "page" : undefined}
            className={interactiveLink + (href === selected ? " bg-canvas text-action underline decoration-2 underline-offset-4" : " text-ink")}>{label}</Link>)}
        </nav>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 text-sm">
          <span className="wrap-anywhere text-muted">{name}</span>
          <LogoutButton citizen />
        </div>
      </div>
    </div>
    <main id="noi-dung" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 py-6 sm:px-6 sm:py-9">
      {children}
    </main>
  </>;
}
