"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { area, button, card, dateLabel, field, link, states, useIntake, vehicles, type Catalog, type EventSummary } from "./client";

export function EventList({ verification = false, initialFilters = "", v2 = false }: {
  verification?: boolean; initialFilters?: string; v2?: boolean;
}) {
  const router = useRouter();
  const path = verification ? "/quan-ly/xac-minh" : area;
  const defaultFilters = verification ? "statusGroup=awaiting_verification" : "";
  const [filters, setFilters] = useState(initialFilters || defaultFilters);
  const [cursor, setCursor] = useState("");
  const [revision, setRevision] = useState(0);
  const selected = new URLSearchParams(filters);
  const query = new URLSearchParams(selected);
  if (v2 && !query.has("includeTotal")) query.set("includeTotal", "1");
  if (cursor) query.set("cursor", cursor);
  const catalog = useIntake<{ data: Catalog }>("/events/catalog", revision);
  const list = useIntake<{ data: EventSummary[]; page: { nextCursor: string | null; total?: number } }>("/events?" + query, revision);
  const rows = list?.data?.data;

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const key of ["q", "status", "cameraSourceId", "from", "to"]) {
      const value = String(values.get(key) ?? "").trim();
      if (value) next.set(key, value);
    }
    if (next.get("status") === "awaiting_verification") {
      next.delete("status");
      next.set("statusGroup", "awaiting_verification");
    }
    for (const key of ["orgUnitId", "includeTotal"]) {
      const value = selected.get(key);
      if (value) next.set(key, value);
    }
    setCursor("");
    if (!v2) {
      setFilters(next.toString());
    } else if (next.toString() === initialFilters) {
      setFilters(next.toString());
      setRevision((value) => value + 1);
    } else {
      setFilters(next.toString());
      router.push(path + (next.size ? "?" + next : ""));
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-6">
      {!v2 && <nav aria-label="Điều hướng nội bộ" className="mb-4 flex flex-wrap gap-4 text-sm">
        <Link href="/quan-ly" className={link}>Nội bộ</Link>
        <Link href="/quan-ly/tong-quan" className={link}>Tổng quan</Link>
        <Link href={verification ? area : "/quan-ly/xac-minh"} className={link}>{verification ? "Bản ghi camera" : "Xác minh"}</Link>
      </nav>}
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{verification ? "Xác minh sự kiện" : "Bản ghi camera"}</h1>
          <p className="mt-1 text-sm text-muted">Theo dõi sự kiện nghi vấn trong phạm vi đơn vị được phân công.</p>
        </div>
        {catalog?.data?.data.canCreate && <Link className={button} href={area + "/tiep-nhan"}>Tiếp nhận bản ghi</Link>}
      </header>
      {catalog?.error && <p className="mb-3 text-danger" role="alert">{catalog.error}</p>}
      <form role="search" aria-label="Bộ lọc bản ghi" autoComplete="off" onSubmit={search} className={card + " grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3"}>
        <label className="min-w-0 space-y-1 text-sm font-semibold">Tìm bản ghi<input type="search" name="q" spellCheck={false} placeholder="Biển số, địa điểm hoặc mã nguồn…" maxLength={120} defaultValue={selected.get("q") ?? ""} className={field} /></label>
        <label className="min-w-0 space-y-1 text-sm font-semibold">Trạng thái<select name="status" defaultValue={selected.get("statusGroup") ?? selected.get("status") ?? ""} className={field}>
          <option value="">Tất cả trạng thái</option>
          <option value="awaiting_verification">Chờ xác minh</option>
          {Object.entries(states).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select></label>
        <label className="min-w-0 space-y-1 text-sm font-semibold">Nguồn camera<select key={catalog?.data ? "ready" : "loading"} name="cameraSourceId" defaultValue={selected.get("cameraSourceId") ?? ""} className={field}>
          <option value="">Tất cả nguồn</option>
          {catalog?.data?.data.sources.map((source) => <option key={source.id} value={source.id}>{source.label}</option>)}
        </select></label>
        <label className="min-w-0 space-y-1 text-sm font-semibold">Phát hiện từ ngày
          <input type="date" name="from" defaultValue={selected.get("from") ?? ""} className={field} />
        </label>
        <label className="min-w-0 space-y-1 text-sm font-semibold">Phát hiện đến ngày
          <input type="date" name="to" defaultValue={selected.get("to") ?? ""} className={field} />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button className={button}>Lọc bản ghi</button>
          {initialFilters && <Link className={link} href={v2 ? path : area}>Xóa bộ lọc</Link>}
        </div>
        {selected.has("orgUnitId") && <p className="text-sm text-muted sm:col-span-2 lg:col-span-3">
          Đang lọc theo đơn vị đã chọn.
        </p>}
      </form>
      <div className={card + " mt-4"} aria-busy={!list}>
        {!list && <p role="status">Đang tải bản ghi…</p>}
        {list?.error && <div role="alert"><p className="text-danger">{list.error}</p>
          <button className={link + " mt-2"} onClick={() => setRevision((value) => value + 1)}>Tải lại</button>
        </div>}
        {rows?.length === 0 && <p className="text-muted">Chưa có bản ghi phù hợp.</p>}
        {list?.data?.page.total !== undefined && <p className="mb-3 text-sm text-muted" role="status">{list.data.page.total} bản ghi</p>}
        {!!rows?.length && <ul className="divide-y divide-outline">
          {rows.map((row) => <li className="grid gap-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1.25fr_1fr_auto] sm:items-center" key={row.id}>
            <div className="min-w-0">
              <Link href={area + "/" + row.id} className={link + " font-semibold"}>{row.plateObserved}</Link>
              <p className="wrap-anywhere text-sm text-muted">{row.locationText} · {vehicles[row.vehicleTypeObserved]}</p>
            </div>
            <div className="text-sm">
              <p>Phát hiện {dateLabel(row.detectedAt)}</p>
              <p className="text-muted">Xảy ra {dateLabel(row.occurredAt)}</p>
              <p className="text-muted">{row.cameraSource.label} · {row._count.evidence} ảnh</p>
            </div>
            <span className="w-fit rounded-md border border-outline bg-canvas px-2.5 py-1 text-sm font-medium">{states[row.status]}</span>
          </li>)}
        </ul>}
      </div>
      {(cursor || list?.data?.page.nextCursor) && <div className="mt-4 flex gap-4">
        {cursor && <button className={link} onClick={() => setCursor("")}>Về trang đầu</button>}
        {list?.data?.page.nextCursor && <button className={button} onClick={() => setCursor(list.data!.page.nextCursor!)}>Trang sau</button>}
      </div>}
    </main>
  );
}
