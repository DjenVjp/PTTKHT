"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { button, card, field, link, useIntake, vehicles } from "../intake/client";
import { caseDateLabel, casesPath, caseStates, type CaseList } from "./client";

const sorts = [
  ["opened_desc", "Hồ sơ mở gần nhất"], ["occurred_desc", "Sự kiện mới nhất"],
  ["occurred_asc", "Sự kiện cũ nhất"], ["number_asc", "Mã hồ sơ (A–Z)"], ["number_desc", "Mã hồ sơ (Z–A)"],
];

const numbers = new Intl.NumberFormat("vi-VN");

export function CaseListView({ query, v2 = false }: { query: string; v2?: boolean }) {
  const router = useRouter();
  const [refresh, setRefresh] = useState(0);
  const state = useIntake<CaseList>("/cases" + (query ? "?" + query : ""), refresh);
  const data = state?.data;
  const filters = new URLSearchParams(query);
  const selectedUnit = filters.get("orgUnitId")?.toLowerCase();
  const units = data?.filters.units ?? [];
  const unitOptions = selectedUnit && !units.some((unit) => unit.id === selectedUnit)
    ? [{ id: selectedUnit, name: "Đơn vị đang lọc" }, ...units] : units;
  const byPage = (page: number) => {
    const next = new URLSearchParams(query);
    next.set("page", String(page));
    return casesPath + "?" + next;
  };
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value.trim()) next.set(key, value.trim());
    }
    if (next.get("status") === "closed") {
      next.delete("status");
      next.set("statusGroup", "closed");
    }
    if (v2 && next.get("sort") === "opened_desc") next.delete("sort");
    router.push(casesPath + (next.size ? "?" + next : ""));
  }

  const hasAdvancedFilters = ["orgUnitId", "assignedTo", "vehicleType", "from", "to", "sort"].some((key) => filters.has(key));
  const showUnitFilter = !v2 || unitOptions.length > 1 || Boolean(selectedUnit);
  const advancedFields = <>
    {showUnitFilter && <label className="space-y-1 text-sm font-semibold">Đơn vị
      <select className={field} name="orgUnitId" defaultValue={selectedUnit ?? ""}>
        <option value="">Tất cả đơn vị trong phạm vi</option>
        {unitOptions.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
      </select>
    </label>}
    <label className="space-y-1 text-sm font-semibold">Người xử lý
      <select className={field} name="assignedTo" defaultValue={filters.get("assignedTo") ?? ""}>
        <option value="">Tất cả người xử lý</option>
        {filters.get("assignedTo") && !data?.filters.assignees.some((user) => user.id === filters.get("assignedTo")) &&
          <option value={filters.get("assignedTo")!}>Người xử lý đang lọc</option>}
        {data?.filters.assignees.map((user) => <option key={user.id} value={user.id}>{user.displayNameMock}</option>)}
      </select>
    </label>
    <label className="space-y-1 text-sm font-semibold">Loại phương tiện
      <select className={field} name="vehicleType" defaultValue={filters.get("vehicleType") ?? ""}>
        <option value="">Tất cả loại phương tiện</option>
        {Object.entries(vehicles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <label className="space-y-1 text-sm font-semibold">Xảy ra từ ngày
      <input className={field} name="from" type="date" defaultValue={filters.get("from") ?? ""} />
    </label>
    <label className="space-y-1 text-sm font-semibold">Xảy ra đến ngày
      <input className={field} name="to" type="date" defaultValue={filters.get("to") ?? ""} />
    </label>
    <label className="space-y-1 text-sm font-semibold">Sắp xếp
      <select className={field} name="sort" defaultValue={filters.get("sort") ?? "opened_desc"}>
        {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
  </>;

  return <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-6">
    {!v2 && <nav aria-label="Điều hướng nội bộ" className="mb-4 flex flex-wrap gap-4 text-sm">
      <Link className={link} href="/quan-ly">Khu vực nội bộ</Link>
      <Link className={link} href="/quan-ly/tong-quan">Tổng quan</Link>
      <Link className={link} href="/quan-ly/du-lieu-vi-pham">Bản ghi camera</Link>
    </nav>}
    <h1 className="mb-5 text-balance text-2xl font-semibold">Hồ sơ phạt nguội</h1>
    <form key={query} autoComplete="off" onSubmit={apply} className={card + " mb-5 space-y-4"} role="search" aria-label="Bộ lọc hồ sơ">
      <div className={"grid gap-3 sm:grid-cols-2" + (v2 ? "" : " lg:grid-cols-4")}>
        <label className="space-y-1 text-sm font-semibold">Tìm hồ sơ
          <input className={field} name="q" maxLength={100} defaultValue={filters.get("q") ?? ""} spellCheck={false} placeholder="Mã, biển số hoặc hành vi…" />
        </label>
        <label className="space-y-1 text-sm font-semibold">Trạng thái hồ sơ
          <select className={field} name="status" defaultValue={filters.get("statusGroup") ?? filters.get("status") ?? ""}>
            <option value="">Tất cả trạng thái</option>
            <option value="closed">Đã đóng</option>
            {Object.entries(caseStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {!v2 && advancedFields}
      </div>
      {v2 && <details open={hasAdvancedFilters || undefined} className="rounded-md border border-outline px-3">
        <summary className="min-h-11 cursor-pointer rounded py-2 font-semibold text-action hover:bg-canvas focus-visible:outline-2 focus-visible:outline-action">
          Bộ lọc nâng cao
        </summary>
        <div className="grid gap-3 pb-3 sm:grid-cols-2 lg:grid-cols-3">{advancedFields}</div>
      </details>}
      <div className="flex flex-wrap items-center gap-4">
        <button className={button}>Lọc hồ sơ</button>
        <Link href={casesPath} className={link}>Xóa bộ lọc</Link>
      </div>
    </form>
    {!state && <p className={card} role="status">Đang tải danh sách hồ sơ…</p>}
    {state?.error && <div className={card} role="alert"><p className="text-danger">{state.error}</p>
      <button className={link + " mt-2"} onClick={() => setRefresh((value) => value + 1)}>Thử lại</button>
    </div>}
    {data && <>
      {data.data.length ? <>
        {v2 && <ul aria-label="Danh sách hồ sơ" className="grid gap-3 md:grid-cols-2 lg:hidden">
          {data.data.map((row) => <li key={row.id} className={card + " min-w-0 space-y-2"}>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <Link className={link + " inline-flex min-h-11 items-center font-semibold hover:bg-canvas"} href={casesPath + "/" + row.id}>
                <span translate="no">{row.caseNumber}</span>
              </Link>
              <p className="rounded-md bg-canvas px-2 py-1 text-sm font-semibold">{caseStates[row.status]}</p>
            </div>
            <p className="wrap-anywhere text-sm">{row.violationName ?? "Đang đối chiếu hành vi"}</p>
            <p className="text-sm text-muted"><span translate="no">{row.plateObserved}</span> · {caseDateLabel(row.occurredAt)}</p>
          </li>)}
        </ul>}
        <div className={"overflow-x-auto rounded-lg border border-outline bg-surface focus-visible:outline-action" + (v2 ? " hidden lg:block" : "")}
          tabIndex={0} role="region" aria-label="Bảng hồ sơ">
        <table className="w-full min-w-205 text-left text-sm">
          <thead className="bg-canvas text-ink"><tr>
            {["Mã hồ sơ", "Thời điểm", "Biển số", "Hành vi nghi vấn", "Trạng thái", "Người xử lý", "Đơn vị"].map((label) =>
              <th key={label} scope="col" className="whitespace-nowrap px-3 py-3 font-semibold">{label}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-outline">
            {data.data.map((row) => <tr key={row.id}>
              <th scope="row" className="whitespace-nowrap px-3 py-3 font-semibold">
                <Link className={link} href={casesPath + "/" + row.id}>{row.caseNumber}</Link>
              </th>
              <td className="whitespace-nowrap px-3 py-3 tabular-nums">{caseDateLabel(row.occurredAt)}</td>
              <td className="whitespace-nowrap px-3 py-3 font-medium" translate="no">{row.plateObserved}</td>
              <td className="px-3 py-3">{row.violationName}</td>
              <td className="whitespace-nowrap px-3 py-3"><span className="inline-flex items-center whitespace-nowrap rounded-md bg-canvas px-2 py-1 font-semibold">{caseStates[row.status]}</span></td>
              <td className="whitespace-nowrap px-3 py-3">{row.processor?.displayNameMock ?? "Chưa phân công"}</td>
              <td className="px-3 py-3">{row.orgUnit.name}</td>
            </tr>)}
          </tbody>
        </table>
      </div></> : <p className={card} role="status">{query ? "Không tìm thấy hồ sơ phù hợp. Hãy đổi hoặc xóa bộ lọc." :
        "Chưa có hồ sơ trong phạm vi của bạn."}</p>}
      <nav className="mt-4 flex flex-wrap items-center gap-4 text-sm" aria-label="Phân trang hồ sơ">
        <span role="status">{numbers.format(data.page.total)} hồ sơ · Trang {numbers.format(data.page.number)}</span>
        {data.page.number > 1 && <Link className={link} href={byPage(data.page.number - 1)}>Trang trước</Link>}
        {data.page.hasMore && <Link className={link} href={byPage(data.page.number + 1)}>Trang sau</Link>}
      </nav>
    </>}
  </main>;
}
