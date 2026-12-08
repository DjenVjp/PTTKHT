"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { DashboardSummary } from "@/modules/dashboard/service";
import { caseStates, casesPath } from "../cases/client";
import { area, button, card, field, link, states, useIntake } from "../intake/client";

const dashboardPath = "/quan-ly/tong-quan";
const numbers = new Intl.NumberFormat("vi-VN");
const eventLifecycleOrder: (keyof typeof states)[] = [
  "RECEIVED", "VERIFYING", "NEEDS_CORRECTION", "REOPENED_FOR_VERIFICATION", "VERIFIED", "DUPLICATE", "REJECTED",
];
const caseLifecycleOrder: (keyof typeof caseStates)[] = [
  "NEW", "RETURNED_FOR_VERIFICATION", "PENDING_APPROVAL", "NOTIFICATION_PENDING",
  "AWAITING_CONTACT", "UNDER_RESOLUTION", "AWAITING_COMPLIANCE", "CLOSED_COMPLIED", "CLOSED_NO_PENALTY", "TRANSFERRED",
];

function StatusReport<Status extends string>({ title, summary, labels, order, destination }: {
  title: string;
  summary: { total: number; byStatus: { status: Status; count: number }[] };
  labels: Record<Status, string>;
  order: readonly Status[];
  destination: (status?: Status) => string;
}) {
  const rank = (status: Status) => {
    const index = order.indexOf(status);
    return index === -1 ? order.length : index;
  };
  return <div className={card + " min-w-0"}>
    <h3 className="font-semibold">{title}</h3>
    {summary.total ? <table className="mt-3 w-full text-left text-sm" aria-label={title}>
      <thead><tr className="border-b border-outline text-muted">
        <th scope="col" className="py-2">Trạng thái</th>
        <th scope="col" className="py-2 text-right">Số lượng</th>
      </tr></thead>
      <tbody className="divide-y divide-outline">
        {[...summary.byStatus].sort((first, second) => rank(first.status) - rank(second.status))
          .map(({ status, count }) => <tr key={status}>
            <th scope="row" className="py-2 pr-2 font-normal"><Link className={link} href={destination(status)}>{labels[status]}</Link></th>
            <td className="py-2 text-right tabular-nums">{numbers.format(count)}</td>
          </tr>)}
      </tbody>
      <tfoot><tr className="border-t border-outline font-semibold">
        <th scope="row" className="pt-3"><Link className={link} href={destination()}>Xem toàn bộ</Link></th>
        <td className="pt-3 text-right tabular-nums">{numbers.format(summary.total)}</td>
      </tr></tfoot>
    </table> : <p className="mt-3 text-sm text-muted">Không có dữ liệu phù hợp.</p>}
  </div>;
}

export function DashboardView({ query, mode }: { query: string; mode?: "overview" | "statistics" }) {
  const path = mode === "statistics" ? "/quan-ly/thong-ke" : dashboardPath;
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const result = useIntake<{ data: DashboardSummary }>("/dashboard/summary" + (query ? "?" + query : ""), revision);
  const summary = result?.data?.data;
  const filters = new URLSearchParams(query);
  const selectedUnit = filters.get("orgUnitId")?.toLowerCase();
  const units = summary?.units ?? (selectedUnit ? [{ id: selectedUnit, name: "Đơn vị đang lọc" }] : []);
  const showUnitFilter = units.length > 1 || Boolean(selectedUnit);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value) next.set(key, value);
    }
    const nextQuery = next.toString();
    if (nextQuery === query) setRevision((previous) => previous + 1);
    else router.push(path + (nextQuery ? "?" + nextQuery : ""));
  }

  function destination(path: string, extra: Record<string, string>) {
    const next = new URLSearchParams(extra);
    for (const key of ["orgUnitId", "from", "to"]) {
      const value = filters.get(key);
      if (value) next.set(key, value);
    }
    return path + (next.size ? "?" + next : "");
  }

  const countCase = (status: keyof typeof caseStates) =>
    summary?.cases.byStatus.find((row) => row.status === status)?.count ?? 0;

  const cards = [
    { label: "Chờ xác minh", source: "Bản ghi camera", value: summary?.kpis.awaitingVerification,
      href: mode ? "/quan-ly/xac-minh" : destination(area, { statusGroup: "awaiting_verification", includeTotal: "1" }) },
    { label: "Chờ duyệt", source: "Hồ sơ", value: summary?.kpis.pendingApproval,
      href: destination(casesPath, { status: "PENDING_APPROVAL" }) },
    { label: "Đang giải quyết", source: "Hồ sơ", value: summary?.kpis.underResolution,
      href: destination(casesPath, { status: "UNDER_RESOLUTION" }) },
    mode ? { label: "Chờ chấp hành", source: "Hồ sơ",
      value: countCase("AWAITING_COMPLIANCE"),
      href: destination(casesPath, { status: "AWAITING_COMPLIANCE" }) } :
      { label: "Đã đóng", source: "Hồ sơ", value: summary?.kpis.closed,
        href: destination(casesPath, { statusGroup: "closed" }) },
  ];

  const todoItems = summary ? [
    { label: "Bản ghi chờ xác minh", count: summary.kpis.awaitingVerification, href: "/quan-ly/xac-minh" },
    { label: "Hồ sơ mới chờ gửi duyệt", count: countCase("NEW"), href: destination(casesPath, { status: "NEW" }) },
    { label: "Hồ sơ cần xác minh lại", count: countCase("RETURNED_FOR_VERIFICATION"), href: destination(casesPath, { status: "RETURNED_FOR_VERIFICATION" }) },
    { label: "Hồ sơ chờ duyệt", count: countCase("PENDING_APPROVAL"), href: destination(casesPath, { status: "PENDING_APPROVAL" }) },
    { label: "Hồ sơ chờ thông báo", count: countCase("NOTIFICATION_PENDING"), href: destination(casesPath, { status: "NOTIFICATION_PENDING" }) },
    { label: "Hồ sơ chờ liên hệ giải quyết", count: countCase("AWAITING_CONTACT"), href: destination(casesPath, { status: "AWAITING_CONTACT" }) },
    { label: "Hồ sơ đang giải quyết", count: countCase("UNDER_RESOLUTION"), href: destination(casesPath, { status: "UNDER_RESOLUTION" }) },
    { label: "Hồ sơ chờ chấp hành", count: countCase("AWAITING_COMPLIANCE"), href: destination(casesPath, { status: "AWAITING_COMPLIANCE" }) },
  ].filter((item) => item.count > 0) : [];

  return <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-6">
    {!mode && <nav aria-label="Điều hướng nội bộ" className="mb-4 flex flex-wrap gap-4 text-sm">
      <Link href="/quan-ly" className={link}>Khu vực nội bộ</Link>
      <Link href={area} className={link}>Bản ghi camera</Link>
      <Link href={casesPath} className={link}>Hồ sơ</Link>
    </nav>}
    <h1 className="mb-4 text-2xl font-semibold text-balance">{mode === "statistics" ? "Thống kê" : "Tổng quan"}</h1>
    {mode === "overview" && <div className="flex flex-wrap items-center gap-3">
      <Link href={area + "/tiep-nhan"} className={button}>Tiếp nhận bản ghi</Link>
      <Link href={casesPath} className={link}>Xem danh sách hồ sơ</Link>
    </div>}
    {mode !== "overview" && <form key={query} onSubmit={apply} autoComplete="off" role="search" aria-label="Bộ lọc báo cáo" className={card + " space-y-3"}>
      <div className={"grid gap-3 " + (showUnitFilter ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {showUnitFilter && <label className="min-w-0 space-y-1 text-sm font-semibold">Đơn vị
          <select name="orgUnitId" defaultValue={selectedUnit ?? ""} className={field}>
            <option value="">Tất cả đơn vị trong phạm vi</option>
            {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </select>
        </label>}
        <label className="min-w-0 space-y-1 text-sm font-semibold">Từ ngày
          <input type="date" name="from" defaultValue={filters.get("from") ?? ""} className={field} />
        </label>
        <label className="min-w-0 space-y-1 text-sm font-semibold">Đến ngày
          <input type="date" name="to" defaultValue={filters.get("to") ?? ""} className={field} />
        </label>
      </div>
      <p className="text-sm text-muted">Lọc theo ngày phát hiện bản ghi và ngày xảy ra vi phạm.</p>
      <div className="flex flex-wrap items-center gap-4">
        <button className={button}>Áp dụng bộ lọc</button>
        <Link href={path} className={link}>Xóa bộ lọc</Link>
      </div>
    </form>}

    <div className="mt-5" aria-busy={!result}>
      {!result && <p className={card} role="status">{mode === "statistics" ? "Đang tải thống kê…" : "Đang tải tổng quan…"}</p>}
      {result?.error && <div className={card} role="alert">
        <p className="text-danger">{result.error}</p>
        <button className={link + " mt-2"} onClick={() => setRevision((previous) => previous + 1)}>Thử lại</button>
      </div>}
      {summary && <>
        {mode !== "statistics" && <ul aria-label="Chỉ số tổng quan" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cards.map(({ label, source, value, href }) => <li className={card + " min-w-0 transition-colors hover:border-action"} key={label}>
            <Link href={href} className="block rounded-sm font-semibold text-action no-underline hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action">
              <span>{label}</span>
              <span className="mt-1 block text-2xl font-semibold tabular-nums text-ink">{value === undefined ? "—" : numbers.format(value)}</span>
            </Link>
            <p className="mt-1 text-sm text-muted">{source}</p>
          </li>)}
        </ul>}
        {mode === "overview" && <section aria-labelledby="todo-heading" className={card + " mt-5"}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="todo-heading" className="text-lg font-semibold">Việc cần xử lý</h2>
            <Link href="/quan-ly/thong-ke" className={link + " text-sm"}>Xem thống kê đầy đủ</Link>
          </div>
          {todoItems.length ? <ul className="mt-3 divide-y divide-outline text-sm">
            {todoItems.map(({ label, count, href }) => <li key={label} className="flex items-center justify-between gap-3 py-2.5">
              <Link href={href} className={link + " font-medium"}>{label}</Link>
              <span className="shrink-0 rounded-full bg-canvas px-2.5 py-0.5 font-semibold tabular-nums text-ink">
                {numbers.format(count)}
              </span>
            </li>)}
          </ul> : <p className="mt-3 text-sm text-muted">Hiện không có hồ sơ tồn đọng cần xử lý.</p>}
        </section>}
        {mode !== "overview" && <>
        <h2 className="mb-3 mt-6 text-lg font-semibold text-balance">Báo cáo theo trạng thái</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <StatusReport title="Bản ghi camera" summary={summary.events} labels={states} order={eventLifecycleOrder}
            destination={(status) => destination(area, status ? { includeTotal: "1", status } : { includeTotal: "1" })} />
          <StatusReport title="Hồ sơ" summary={summary.cases} labels={caseStates} order={caseLifecycleOrder}
            destination={(status) => destination(casesPath, status ? { status } : {})} />
        </div>
        </>}
      </>}
    </div>
  </main>;
}
