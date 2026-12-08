"use client";

import { useRef, useState, type FormEvent } from "react";
import type { CaseStatus, ObservedVehicleType } from "../../../.local/prisma-client/enums";
import type { lookupCitizenCases } from "@/modules/v2/portal";
import { formatDisplayPlate, validateVietnamPlate } from "@/shared/vietnam-plate";
import { formatVietnamDateTime } from "@/shared/vietnam-time";
import { citizenLink, panel } from "./citizen-layout";
import { vehicleNames } from "./status-copy";

type Lookup = { plate: string; vehicleType: "CAR" | "MOTORCYCLE" | "OTHER" };
type Result = Awaited<ReturnType<typeof lookupCitizenCases>>;
type LookupItem = Omit<Result["data"][number], "occurredAt"> & { occurredAt: string };
type LookupResult = Omit<Result, "data"> & { data: LookupItem[] };

const field = "mt-1 block h-11 w-full rounded-md border border-outline bg-surface px-3 py-0 text-base leading-normal text-ink focus-visible:outline-2 focus-visible:outline-action";
const button = "h-11 touch-manipulation rounded-md bg-action px-5 font-semibold text-white hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-70";
const number = new Intl.NumberFormat("vi-VN");
const publicVehicleTypes = ["CAR", "MOTORCYCLE", "OTHER"] as const;

const platePlaceholders: Record<Lookup["vehicleType"], string> = {
  CAR: "Ví dụ: 30K-482.19",
  MOTORCYCLE: "Ví dụ: 15G1-308.55",
  OTHER: "Ví dụ: 15MĐ1-204.68",
};

function statusBadgeStyle(status: CaseStatus) {
  if (status === "CLOSED_COMPLIED") {
    return "border-emerald-700/30 bg-emerald-50 text-emerald-900";
  }
  return "border-amber-700/30 bg-amber-50 text-amber-950";
}

function UnitDetails({ unit }: { unit: { name: string; addressMock: string | null; contactPhoneMock: string | null } }) {
  return (
    <div className="space-y-0.5">
      <p className="font-medium text-ink">{unit.name}</p>
      {unit.addressMock && <p className="text-xs text-muted">Địa chỉ: {unit.addressMock}</p>}
      {unit.contactPhoneMock && <p className="text-xs text-muted tabular-nums">Điện thoại: {unit.contactPhoneMock}</p>}
    </div>
  );
}

export function CitizenLookup() {
  const [vehicleType, setVehicleType] = useState<Lookup["vehicleType"]>("CAR");
  const [submitted, setSubmitted] = useState<Lookup | null>(null);
  const [results, setResults] = useState<LookupResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState(false);
  const plateField = useRef<HTMLInputElement>(null);

  async function lookup(query: Lookup, page: number) {
    if (pending) return;
    const validation = validateVietnamPlate(query.plate, query.vehicleType, { allowLegacySimV2: true });
    if (!validation.valid) {
      setError(validation.reason);
      setInvalid(true);
      plateField.current?.focus();
      return;
    }
    setPending(true);
    setError("");
    setInvalid(false);
    try {
      const response = await fetch("/api/v1/citizen/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...query, page }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setError(body?.error?.message ?? "Chưa thể tra cứu lúc này. Vui lòng thử lại.");
        if (response.status === 400) {
          setInvalid(true);
          plateField.current?.focus();
        }
        return;
      }
      setResults(await response.json());
      setSubmitted(query);
    } catch {
      setError("Không thể kết nối đến hệ thống. Vui lòng kiểm tra và thử lại.");
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setResults(null);
    void lookup(
      {
        plate: String(fields.get("plate") ?? ""),
        vehicleType: String(fields.get("vehicleType") ?? "CAR") as Lookup["vehicleType"],
      },
      1,
    );
  }

  const queriedAtLabel = results ? formatVietnamDateTime(results.queriedAt) : "";
  const displayPlate = results
    ? (results.data[0]?.plateObserved ?? formatDisplayPlate(results.plate, results.vehicleType))
    : "";
  const allResolved = Boolean(
    results &&
    results.total > 0 &&
    results.page === 1 &&
    !results.hasMore &&
    results.data.length === results.total &&
    results.data.every((row) => row.status === "CLOSED_COMPLIED"),
  );

  return (
    <div className="space-y-6">
      <form onSubmit={submit} method="post" role="search" aria-label="Tra cứu vi phạm theo biển kiểm soát" className={panel} aria-busy={pending}>
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]">
          <label className="text-sm font-semibold">
            Loại phương tiện
            <select
              name="vehicleType"
              className={field}
              value={vehicleType}
              onChange={(event) => {
                setVehicleType(event.target.value as Lookup["vehicleType"]);
                setError("");
                setInvalid(false);
              }}
            >
              {publicVehicleTypes.map((value) => (
                <option key={value} value={value}>{vehicleNames[value]}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Biển kiểm soát
            <input
              ref={plateField}
              name="plate"
              className={field + " uppercase placeholder:normal-case"}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={24}
              required
              placeholder={platePlaceholders[vehicleType]}
              aria-invalid={invalid || undefined}
              aria-describedby={error ? "lookup-error" : undefined}
            />
          </label>
          <button type="submit" className={button} disabled={pending}>
            {pending ? "Đang tra cứu…" : "Tra cứu"}
          </button>
        </div>
        <p id="lookup-error" role="alert" className={error ? "rounded-md border border-danger bg-[#fff0ef] px-3 py-2 text-sm text-danger" : "sr-only"}>
          {error}
        </p>
      </form>

      {pending && (
        <p role="status" className={panel + " text-sm text-muted"}>
          Đang tra cứu dữ liệu vi phạm…
        </p>
      )}

      {!pending && results && results.total === 0 && (
        <section
          role="status"
          aria-live="polite"
          data-testid="lookup-empty"
          className="space-y-3 rounded-lg border border-emerald-700/35 bg-emerald-50/80 p-5 text-emerald-950 sm:p-6"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-emerald-700 px-3 py-1 text-xs font-semibold text-white">
              Không phát hiện vi phạm
            </span>
            <span className="text-sm font-semibold" translate="no">{displayPlate}</span>
            <span className="text-sm text-emerald-900">· {vehicleNames[results.vehicleType as ObservedVehicleType]}</span>
          </div>
          <p className="text-base font-medium">
            Chưa phát hiện lỗi vi phạm giao thông qua hình ảnh đối với phương tiện này tại thời điểm tra cứu.
          </p>
          <dl className="grid gap-2 border-t border-emerald-700/20 pt-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-emerald-900/80">Biển kiểm soát</dt>
              <dd className="font-semibold" translate="no">{displayPlate}</dd>
            </div>
            <div>
              <dt className="text-emerald-900/80">Loại phương tiện</dt>
              <dd className="font-semibold">{vehicleNames[results.vehicleType as ObservedVehicleType]}</dd>
            </div>
            <div>
              <dt className="text-emerald-900/80">Thời điểm tra cứu</dt>
              <dd className="font-semibold tabular-nums">
                <time dateTime={results.queriedAt}>{queriedAtLabel}</time>
              </dd>
            </div>
          </dl>
        </section>
      )}

      {!pending && results && results.total > 0 && (
        <div className="space-y-4">
          <section
            role="status"
            aria-live="polite"
            data-testid="lookup-found"
            className={allResolved
              ? "space-y-2 rounded-lg border border-emerald-700/35 bg-emerald-50/80 p-4 text-emerald-950 sm:p-5"
              : "space-y-2 rounded-lg border border-amber-700/35 bg-amber-50/80 p-4 text-amber-950 sm:p-5"}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={allResolved
                  ? "inline-flex items-center rounded-full bg-emerald-700 px-3 py-1 text-xs font-semibold text-white"
                  : "inline-flex items-center rounded-full bg-amber-700 px-3 py-1 text-xs font-semibold text-white"}>
                  {allResolved
                    ? `Đã hoàn tất xử lý (${number.format(results.total)} vi phạm)`
                    : `Phát hiện ${number.format(results.total)} vi phạm`}
                </span>
                <span className="text-sm font-semibold" translate="no">{displayPlate}</span>
                <span className={allResolved ? "text-sm text-emerald-900" : "text-sm text-amber-900"}>
                  · {vehicleNames[results.vehicleType as ObservedVehicleType]}
                </span>
              </div>
              <p className={allResolved ? "text-xs tabular-nums text-emerald-900" : "text-xs tabular-nums text-amber-900"}>
                Tra cứu lúc <time dateTime={results.queriedAt}>{queriedAtLabel}</time>
              </p>
            </div>
            <p className="text-sm">
              {allResolved
                ? "Các lỗi vi phạm ghi nhận đối với phương tiện này đã hoàn tất chấp hành và đóng hồ sơ."
                : "Vui lòng liên hệ nơi giải quyết vụ việc ghi trong từng bảng kết quả để đối chiếu hình ảnh và làm thủ tục xử lý."}
            </p>
          </section>

          <ol aria-label="Kết quả tra cứu" className="grid gap-4">
            {results.data.map((row, index) => {
              const order = (results.page - 1) * 12 + index + 1;
              return (
                <li
                  key={`${row.plateObserved}-${row.occurredAt}-${order}`}
                  className="overflow-hidden rounded-lg border border-outline bg-surface"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-canvas px-4 py-2.5">
                    <h2 className="text-sm font-semibold text-ink sm:text-base">
                      Vi phạm #{order} · <span translate="no">{row.plateObserved}</span>
                    </h2>
                    <span className={"shrink-0 rounded border px-2.5 py-0.5 text-xs font-semibold " + statusBadgeStyle(row.status)}>
                      {row.statusLabel}
                    </span>
                  </div>
                  <table className="w-full border-collapse text-left text-sm">
                    <tbody className="divide-y divide-outline">
                      <tr>
                        <th scope="row" className="w-[38%] border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:w-56 sm:px-4">
                          Biển kiểm soát
                        </th>
                        <td className="px-3 py-2.5 font-semibold text-ink sm:px-4" translate="no">{row.plateObserved}</td>
                      </tr>
                      <tr>
                        <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                          Màu biển
                        </th>
                        <td className="px-3 py-2.5 text-ink sm:px-4">{row.plateColor}</td>
                      </tr>
                      <tr>
                        <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                          Loại phương tiện
                        </th>
                        <td className="px-3 py-2.5 text-ink sm:px-4">{vehicleNames[row.vehicleTypeObserved]}</td>
                      </tr>
                      <tr>
                        <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                          Thời gian vi phạm
                        </th>
                        <td className="px-3 py-2.5 tabular-nums text-ink sm:px-4">
                          <time dateTime={row.occurredAt}>{formatVietnamDateTime(row.occurredAt)}</time>
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                          Địa điểm vi phạm
                        </th>
                        <td className="wrap-anywhere px-3 py-2.5 text-ink sm:px-4">{row.locationText}</td>
                      </tr>
                      <tr>
                        <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                          Hành vi vi phạm
                        </th>
                        <td className="wrap-anywhere px-3 py-2.5 font-medium text-ink sm:px-4">{row.violationName}</td>
                      </tr>
                      <tr>
                        <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                          Trạng thái
                        </th>
                        <td className="px-3 py-2.5 sm:px-4">
                          <span className={"inline-flex rounded border px-2 py-0.5 text-xs font-semibold " + statusBadgeStyle(row.status)}>
                            {row.statusLabel}
                          </span>
                        </td>
                      </tr>
                      {row.noticeNumber && (
                        <tr>
                          <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                            Số thông báo
                          </th>
                          <td className="px-3 py-2.5 font-medium text-ink sm:px-4" translate="no">{row.noticeNumber}</td>
                        </tr>
                      )}
                      <tr>
                        <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                          Đơn vị phát hiện
                        </th>
                        <td className="wrap-anywhere px-3 py-2.5 sm:px-4">
                          <UnitDetails unit={row.detectingUnit} />
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" className="border-r border-outline bg-canvas/50 px-3 py-2.5 align-top font-semibold text-muted sm:px-4">
                          Nơi giải quyết vụ việc
                        </th>
                        <td className="wrap-anywhere px-3 py-2.5 sm:px-4">
                          <UnitDetails unit={row.resolvingUnit} />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </li>
              );
            })}
          </ol>

          {submitted && (results.page > 1 || results.hasMore) && (
            <nav aria-label="Các trang kết quả" className="flex flex-wrap items-center gap-3">
              {results.page > 1 && (
                <button type="button" className={citizenLink} disabled={pending} onClick={() => void lookup(submitted, results.page - 1)}>
                  Trang trước
                </button>
              )}
              <span className="text-sm tabular-nums">Trang {number.format(results.page)}</span>
              {results.hasMore && (
                <button type="button" className={citizenLink} disabled={pending} onClick={() => void lookup(submitted, results.page + 1)}>
                  Trang sau
                </button>
              )}
            </nav>
          )}
        </div>
      )}

      <section aria-labelledby="lookup-process-heading" className={panel}>
        <h2 id="lookup-process-heading" className="text-base font-semibold text-ink">Quy trình tra cứu và giải quyết</h2>
        <ol className="grid gap-4 text-sm text-muted sm:grid-cols-3">
          <li>
            <span className="font-semibold text-ink">1. Tra cứu phương tiện:</span> Chọn đúng loại phương tiện và nhập biển kiểm soát để kiểm tra thông tin ghi nhận qua camera.
          </li>
          <li>
            <span className="font-semibold text-ink">2. Liên hệ nơi giải quyết:</span> Nếu có vi phạm, liên hệ đơn vị ghi trên kết quả để đối chiếu hình ảnh và lập biên bản.
          </li>
          <li>
            <span className="font-semibold text-ink">3. Chấp hành quyết định:</span> Thực hiện nghĩa vụ theo quyết định xử phạt; trạng thái sẽ cập nhật sau khi hồ sơ hoàn tất.
          </li>
        </ol>
      </section>
    </div>
  );
}
