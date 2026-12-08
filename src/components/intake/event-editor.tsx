"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import type { ObservedVehicleType } from "../../../.local/prisma-client/enums";
import { validateVietnamPlate } from "@/shared/vietnam-plate";
import { area, button, card, errorMessage, field, intakeApi, jsonRequest, link, localDate, timestamp, useIntake, vehicles, type Catalog, type EventDetail } from "./client";

const maxBytes = 5 * 1024 * 1024;
const allowedMimes = new Set(["image/png", "image/jpeg"]);

const platePlaceholders: Record<ObservedVehicleType, string> = {
  CAR: "Ví dụ: 30K-482.19",
  MOTORCYCLE: "Ví dụ: 15G1-308.55",
  OTHER: "Ví dụ: 15MĐ1-204.68",
  UNKNOWN: "Ví dụ: 30K-482.19",
};

export function EventEditor({ event, evidence = false, onSaved }: { event?: EventDetail; evidence?: boolean; onSaved?: () => void }) {
  const catalog = useIntake<{ data: Catalog }>("/events/catalog");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [createdEventId, setCreatedEventId] = useState<string | null>(null);
  const [vehicleType, setVehicleType] = useState<ObservedVehicleType>(event?.vehicleTypeObserved ?? "CAR");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const idempotency = useRef<{ data: string; key: string }>(null);
  const router = useRouter();
  const sources = catalog?.data?.data.sources.filter(({ canCreate }) => canCreate);

  async function submit(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    if (pending) return;
    const fields = new FormData(submission.currentTarget);
    const get = (name: string) => String(fields.get(name) ?? "");
    const observedType = get("vehicleTypeObserved") as ObservedVehicleType;
    const plate = get("plateObserved");
    const plateCheck = validateVietnamPlate(plate, observedType, { allowLegacySim: true });
    if (!plateCheck.valid) {
      setError(plateCheck.reason);
      return;
    }
    if (!event && selectedFile) {
      if (!allowedMimes.has(selectedFile.type)) {
        setError("Ảnh chứng cứ chỉ hỗ trợ định dạng PNG hoặc JPEG.");
        return;
      }
      if (selectedFile.size > maxBytes) {
        setError("Ảnh chứng cứ vượt quá dung lượng tối đa 5 MiB.");
        return;
      }
    }
    setPending(true);
    setError("");
    try {
      const reason = get("missingEvidenceReason").trim();
      const effectiveReason = reason || (!event && selectedFile ? "Ảnh chứng cứ được đính kèm ngay khi tiếp nhận." : "");
      const payload = {
        cameraSourceId: get("cameraSourceId"),
        sourceEventKey: get("sourceEventKey").trim() || undefined,
        plateObserved: plate,
        vehicleTypeObserved: observedType,
        occurredAt: timestamp(get("occurredAt")),
        detectedAt: timestamp(get("detectedAt")),
        locationText: get("locationText"),
        ...(effectiveReason ? { metadata: { missingEvidenceReason: effectiveReason } } : {}),
      };
      if (event) {
        await intakeApi("/events/" + event.id, jsonRequest("PATCH", { expectedVersion: event.version, changes: payload }));
        onSaved?.();
      } else {
        const data = JSON.stringify(payload);
        if (idempotency.current?.data !== data) idempotency.current = { data, key: crypto.randomUUID() };
        const result = await intakeApi<{ data: { id: string; version: number } }>("/events", {
          method: "POST", body: data,
          headers: { "Content-Type": "application/json", "Idempotency-Key": idempotency.current.key },
        });
        if (selectedFile) {
          const upload = new FormData();
          upload.set("file", selectedFile);
          upload.set("capturedAt", payload.occurredAt);
          upload.set("expectedVersion", String(result.data.version));
          try {
            await intakeApi("/events/" + result.data.id + "/evidence", { method: "POST", body: upload });
          } catch (uploadError) {
            setCreatedEventId(result.data.id);
            setError("Đã tạo bản ghi nhưng chưa tải được ảnh đính kèm: " + errorMessage(uploadError));
            return;
          }
        }
        router.push(area + "/" + result.data.id);
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  if (catalog?.error) return <p role="alert" className="text-danger">{catalog.error}</p>;
  if (!sources) return <p role="status">Đang tải danh mục nguồn…</p>;
  if (!sources.length) return <p className="text-muted">Bạn chưa có nguồn camera được phân công để tiếp nhận.</p>;

  return <form method="post" onSubmit={submit} className="grid gap-3 sm:grid-cols-2" aria-busy={pending}>
    <label className="space-y-1 text-sm font-semibold">Nguồn camera<select name="cameraSourceId" className={field} required defaultValue={event?.cameraSource.id ?? ""}>
      <option value="">Chọn nguồn camera</option>
      {sources.map((source) => <option key={source.id} value={source.id}>{source.label}</option>)}
    </select></label>
    <label className="space-y-1 text-sm font-semibold">Mã sự kiện từ nguồn<input name="sourceEventKey" className={field} maxLength={120} placeholder="Tùy chọn" defaultValue={event?.sourceEventKey ?? ""} /></label>
    <label className="space-y-1 text-sm font-semibold">Loại phương tiện
      <select name="vehicleTypeObserved" className={field} value={vehicleType} onChange={(e) => setVehicleType(e.target.value as ObservedVehicleType)}>
        {Object.entries(vehicles).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select>
    </label>
    <label className="space-y-1 text-sm font-semibold">Biển số ghi nhận
      <input name="plateObserved" className={field + " uppercase placeholder:normal-case"} required maxLength={24} defaultValue={event?.plateObserved}
        placeholder={platePlaceholders[vehicleType]} />
    </label>
    <label className="space-y-1 text-sm font-semibold">Thời điểm xảy ra<input type="datetime-local" name="occurredAt" className={field} required defaultValue={event && localDate(event.occurredAt)} /></label>
    <label className="space-y-1 text-sm font-semibold">Thời điểm phát hiện<input type="datetime-local" name="detectedAt" className={field} required defaultValue={event && localDate(event.detectedAt)} /></label>
    <label className="space-y-1 text-sm font-semibold sm:col-span-2">Địa điểm<input name="locationText" className={field} required minLength={3} maxLength={240} defaultValue={event?.locationText} /></label>
    {!event && (
      <label className="space-y-1 text-sm font-semibold sm:col-span-2">
        Ảnh chứng cứ (tùy chọn, tải lên ngay khi lưu)
        <input
          type="file"
          name="evidenceFile"
          accept="image/png,image/jpeg"
          className={field + " file:mr-2 file:font-semibold"}
          onChange={(e) => setSelectedFile(e.currentTarget.files?.[0] ?? null)}
        />
        <span className="block text-xs font-normal text-muted">
          Ảnh PNG hoặc JPEG, tối đa 5 MiB. Nếu chọn ảnh ngay, không cần nhập lý do chưa có chứng cứ.
        </span>
      </label>
    )}
    <label className="space-y-1 text-sm font-semibold sm:col-span-2">
      Lý do chưa có chứng cứ{!event && selectedFile ? " (tùy chọn khi đã chọn ảnh)" : ""}
      <textarea
        name="missingEvidenceReason"
        className={field}
        rows={2}
        required={!evidence && !selectedFile}
        maxLength={500}
        defaultValue={event?.missingEvidenceReason ?? ""}
      />
    </label>
    {error && <div role="alert" className="space-y-1 text-sm text-danger sm:col-span-2">
      <p>{error}</p>
      {createdEventId && <Link href={area + "/" + createdEventId} className={link}>Mở bản ghi vừa tạo để tải ảnh lại</Link>}
    </div>}
    <button className={button + " w-fit"} disabled={pending}>{pending ? "Đang lưu…" : event?.status === "NEEDS_CORRECTION" ? "Gửi lại để xác minh" : event ? "Lưu thay đổi" : "Tạo bản ghi"}</button>
  </form>;
}

export function NewEventPage() {
  return <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-7 sm:px-6">
    <Link href={area} className={link + " mb-4 inline-block"}>Về danh sách bản ghi</Link>
    <section className={card}>
      <h1 className="text-2xl font-semibold">Tiếp nhận bản ghi camera</h1>
      <p className="mb-5 mt-2 text-sm text-muted">Nhập thông tin sự kiện vi phạm và đính kèm ảnh chứng cứ (có thể tải lên ngay hoặc bổ sung sau khi lưu).</p>
      <EventEditor />
    </section>
  </main>;
}
