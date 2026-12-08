"use client";

import { useState, type FormEvent } from "react";
import type { EditionSnapshot } from "@/modules/publications/edition-contract";

const vehicles = { CAR: "Ô tô", MOTORCYCLE: "Xe máy", OTHER: "Phương tiện khác" };
const behaviors = { SIGNAL: "Vi phạm tín hiệu giao thông", LANE: "Vi phạm làn đường", SPEED: "Vi phạm tốc độ" };
const areas = { DEMO_AREA_A: "Khu mô phỏng A", DEMO_AREA_B: "Khu mô phỏng B" };
const statuses = { NOTICE_RECORDED: "Đã ghi nhận thông báo" };
const fieldClass = "mt-1 block min-h-11 w-full rounded-md border border-outline bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-action";

export function DemoLookupForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<EditionSnapshot[] | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    setError("");
    setResults(null);
    setPending(true);
    try {
      const response = await fetch("/api/v1/demo/violations/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plate: fields.get("plate"), vehicleType: fields.get("vehicleType") }),
      });
      const body = await response.json();
      if (response.ok) setResults(body.data);
      else setError(body.error.message);
    } catch {
      setError("Không thể kết nối với hệ thống. Vui lòng thử lại.");
    } finally {
      setPending(false);
    }
  }

  return <>
    <form method="post" onSubmit={submit} className="rounded-lg border border-outline bg-surface p-5 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="lookup-plate" className="text-sm font-semibold">Biển số xe</label>
          <input id="lookup-plate" name="plate" maxLength={24} autoComplete="off" autoCapitalize="characters"
            spellCheck={false} aria-describedby="lookup-plate-hint" className={fieldClass} />
          <p id="lookup-plate-hint" className="mt-1.5 text-sm text-muted">Nhập DEMO và sáu chữ số.</p>
        </div>
        <div>
          <label htmlFor="lookup-vehicle" className="text-sm font-semibold">Loại phương tiện</label>
          <select id="lookup-vehicle" name="vehicleType" defaultValue="" className={fieldClass}>
            <option value="" disabled>Chọn loại phương tiện</option>
            {Object.entries(vehicles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </div>
      <button type="submit" disabled={pending}
        className="mt-5 min-h-11 w-full rounded-md bg-action px-5 font-semibold text-white hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-70 sm:w-auto">
        Tra cứu
      </button>
    </form>
    {error && <p role="alert" className="mt-4 rounded-md border border-danger bg-[#fff0ef] px-4 py-3 text-sm text-danger">{error}</p>}
    <p role="status" className="mt-4 text-sm text-muted">
      {pending ? "Đang tra cứu…" : results?.length === 0 ? "Không tìm thấy vi phạm mô phỏng phù hợp."
        : results ? `Hiển thị ${results.length} kết quả.` : ""}
    </p>
    {Boolean(results?.length) && <section aria-labelledby="lookup-results" className="mt-4">
      <h2 id="lookup-results" className="mb-3 text-lg font-semibold">Kết quả vi phạm</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {results?.map((row, index) => <li key={index} className="rounded-lg border border-outline bg-surface p-4">
          <h3 className="font-semibold">{behaviors[row.behaviorGroup]}</h3>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">Biển số</dt><dd className="font-semibold">{row.demoPlate}</dd>
            <dt className="text-muted">Loại phương tiện</dt><dd>{vehicles[row.vehicleType]}</dd>
            <dt className="text-muted">Ngày vi phạm</dt><dd>{row.violationDate.split("-").reverse().join("/")}</dd>
            <dt className="text-muted">Khu vực</dt><dd>{areas[row.demoArea]}</dd>
            <dt className="text-muted">Trạng thái</dt><dd>{statuses[row.demoStatus]}</dd>
          </dl>
        </li>)}
      </ul>
    </section>}
  </>;
}
