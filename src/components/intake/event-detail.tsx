"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { casesPath } from "../cases/client";
import { area, button, card, dateLabel, errorMessage, field, intakeApi, jsonRequest, link, states, useIntake, vehicles,
  type Catalog, type EventDetail } from "./client";
import { EventEditor } from "./event-editor";
import { EvidencePreview } from "./evidence-preview";

const reviewResults = ["VERIFIED", "NEEDS_CORRECTION", "REJECTED", "DUPLICATE"] as const;

function OriginalEventField({ event }: { event: EventDetail }) {
  return <label className="block space-y-1 text-sm font-semibold">Bản ghi gốc
    {event.warnings.length ? <select name="duplicateOfEventId" className={field} required defaultValue="">
      <option value="">Chọn bản ghi gốc</option>
      {event.warnings.map((candidate) => <option key={candidate.id} value={candidate.id}>
        {candidate.plateObserved} · {dateLabel(candidate.occurredAt)} · {candidate.locationText}
      </option>)}
    </select> : <input placeholder="Mã định danh bản ghi gốc" name="duplicateOfEventId" className={field} required maxLength={36} />}
  </label>;
}

export function EventDetailView({ id, v2 = false }: { id: string; v2?: boolean }) {
  const router = useRouter();
  const createAttempt = useRef<{ version: number; key: string }>(null);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<string>("VERIFIED");
  const state = useIntake<{ data: EventDetail }>("/events/" + id, revision);
  const catalog = useIntake<{ data: Catalog }>("/events/catalog");
  const event = state?.data?.data;
  const reload = () => {
    setMessage("");
    setRevision((value) => value + 1);
  };

  async function change(path: string, options: RequestInit) {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      await intakeApi("/events/" + id + path, options);
      reload();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  function upload(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (!event) return;
    const data = new FormData(formEvent.currentTarget);
    data.set("capturedAt", event.occurredAt);
    data.set("expectedVersion", String(event.version));
    void change("/evidence", { method: "POST", body: data });
  }

  function review(path: string, formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (!event) return;
    const data = new FormData(formEvent.currentTarget);
    const values = Object.fromEntries([...data].filter(([, value]) => value !== ""));
    void change(path, jsonRequest("POST", { ...values, expectedVersion: event.version }));
  }

  async function createCase() {
    if (!event || pending) return;
    const version = event.version;
    if (createAttempt.current?.version !== version) createAttempt.current = { version, key: crypto.randomUUID() };
    setPending(true);
    setMessage("");
    try {
      const result = await intakeApi<{ data: { id: string } }>("/events/" + id + "/create-case", {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": createAttempt.current.key },
        body: JSON.stringify({ expectedVersion: version }),
      });
      router.push(casesPath + "/" + result.data.id);
    } catch (error) {
      setMessage(errorMessage(error));
      setPending(false);
    }
  }

  return <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-6">
    {!v2 && <nav aria-label="Điều hướng nội bộ" className="mb-4 flex flex-wrap gap-4 text-sm">
      <Link href={area} className={link}>Danh sách bản ghi</Link>
      <Link href="/quan-ly/xac-minh" className={link}>Xác minh</Link>
      <Link href={casesPath} className={link}>Hồ sơ phạt nguội</Link>
    </nav>}
    {!state && <p role="status">Đang tải chi tiết bản ghi…</p>}
    {state?.error && <div role="alert"><p className="text-danger">{state.error}</p><button onClick={reload} className={link}>Tải lại</button></div>}
    {event && <>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Bản ghi camera {event.plateObserved}</h1>
          <p className="mt-1 text-sm text-muted">{event.orgUnit.name} · Sự kiện nghi vấn{!v2 && ` · Phiên bản ${event.version}`}</p>
        </div>
        <span className="rounded-md border border-outline bg-white px-3 py-1 font-semibold" data-testid="event-state">{states[event.status]}</span>
      </header>
      {v2 && event.v2ReadOnly && <p role="status" data-testid="event-readonly-notice" className="mb-4 rounded-md border border-outline bg-surface px-4 py-3 text-sm text-muted">
        Hồ sơ liên kết thuộc cán bộ {event.readOnlyOwnerName ?? "khác trong đơn vị"} phụ trách. Bạn đang xem bản ghi ở chế độ chỉ đọc.
      </p>}
      {message && <div role="alert" className="mb-4 rounded-md border border-danger bg-white px-4 py-3 text-danger">
        <p>{message}</p><button type="button" onClick={reload} className={link + " mt-1"}>Tải lại bản ghi</button>
      </div>}
      <div className="grid items-start gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="grid min-w-0 gap-4">
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Hồ sơ liên kết</h2>
            {event.linkedCase ? <Link href={casesPath + "/" + event.linkedCase.id} className={link}>Xem hồ sơ {event.linkedCase.caseNumber}</Link> :
              event.allowed.createCase ? <button className={button} disabled={pending} onClick={() => void createCase()}>Lập hồ sơ</button> :
                <p className="text-sm text-muted">{event.status === "VERIFIED" ?
                  "Chỉ người xử lý trong đơn vị mới lập được hồ sơ từ bản ghi chưa liên kết." : "Cần kết luận đã xác minh để lập hồ sơ."}</p>}
          </section>
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Thông tin tiếp nhận</h2>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">Nguồn camera</dt><dd>{event.cameraSource.label}</dd></div>
              {!v2 && <div><dt className="text-muted">Mã sự kiện từ nguồn</dt><dd className="wrap-anywhere">{event.sourceEventKey ?? "Chưa cung cấp"}</dd></div>}
              {!v2 && <div><dt className="text-muted">Biển số chuẩn hóa</dt><dd>{event.plateNormalized}</dd></div>}
              <div><dt className="text-muted">Loại phương tiện</dt><dd>{vehicles[event.vehicleTypeObserved]}</dd></div>
              <div><dt className="text-muted">Thời điểm xảy ra</dt><dd className="tabular-nums">{dateLabel(event.occurredAt)}</dd></div>
              <div><dt className="text-muted">Thời điểm phát hiện</dt><dd className="tabular-nums">{dateLabel(event.detectedAt)}</dd></div>
              <div className="sm:col-span-2"><dt className="text-muted">Địa điểm</dt><dd className="wrap-anywhere">{event.locationText}</dd></div>
              {!event.evidence.length && event.missingEvidenceReason &&
                <div className="sm:col-span-2"><dt className="text-muted">Lý do chưa có ảnh</dt><dd className="wrap-anywhere">{event.missingEvidenceReason}</dd></div>}
            </dl>
            {event.duplicateOfEventId && <Link href={area + "/" + event.duplicateOfEventId} className={link + " mt-4 inline-block"}>Xem bản ghi gốc</Link>}
            {event.allowed.edit && <details className="mt-4 border-t border-outline pt-3">
              <summary className="cursor-pointer font-semibold text-action">{event.status === "NEEDS_CORRECTION" ? "Bổ sung thông tin và gửi lại" : "Chỉnh sửa thông tin"}</summary>
              <div className="mt-3"><EventEditor event={event} evidence={event.evidence.length > 0} onSaved={reload} /></div>
            </details>}
          </section>
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Ảnh chứng cứ</h2>
            {!event.evidence.length && <p className="text-sm text-muted">Chưa có ảnh đính kèm.</p>}
            <ul className="divide-y divide-outline">
              {event.evidence.map((row) => <li key={row.id} className="space-y-2 py-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold">Ảnh {row.revision} · {row.mime === "image/png" ? "PNG" : "JPEG"}</span>
                  <span className="text-sm text-muted">{Math.ceil(row.sizeBytes / 1024)} KiB</span>
                </div>
                <p className="text-sm text-muted tabular-nums">Thời điểm ghi nhận: {dateLabel(row.capturedAt)}</p>
                <EvidencePreview
                  id={row.id}
                  revision={row.revision}
                  alt={`Ảnh chứng cứ ${row.revision} của phương tiện ${event.plateObserved}`}
                  title={`Bản ghi ${event.plateObserved} · Ảnh ${row.revision}`}
                  subtitle={`${event.locationText} · ${dateLabel(row.capturedAt)}`}
                  openInLightboxOnLink={v2}
                />
              </li>)}
            </ul>
            {event.allowed.upload && <form method="post" encType="multipart/form-data" onSubmit={upload} className="mt-3 grid gap-2 border-t border-outline pt-3">
              <label className="space-y-1 text-sm font-semibold">Chọn ảnh chứng cứ
                <input type="file" name="file" required accept="image/png,image/jpeg" className={field + " file:mr-2 file:font-semibold"} />
              </label>
              <p className="text-xs text-muted">Ảnh PNG hoặc JPEG, tối đa 5 MiB. Thời điểm chụp lấy theo thời điểm sự kiện.</p>
              <button className={button + " w-fit"} disabled={pending}>Tải lên chứng cứ</button>
            </form>}
          </section>
        </div>
        <div className="grid min-w-0 gap-4">
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Cảnh báo nghi trùng</h2>
            {!event.warnings.length && <p className="text-sm text-muted">Chưa tìm thấy dấu hiệu nghi trùng.</p>}
            {!!event.warnings.length && <ul className="space-y-2 text-sm">
              {event.warnings.map((candidate) => <li key={candidate.id} className="rounded-md border border-outline bg-canvas px-3 py-2">
                <Link className={link} href={area + "/" + candidate.id}>{candidate.plateObserved}</Link>
                <p className="wrap-anywhere">{candidate.locationText} · {dateLabel(candidate.occurredAt)}</p>
                <p className="text-muted">{candidate.signal === "IMAGE" ? "Trùng mã kiểm ảnh" : "Gần thời điểm, cùng biển số và địa điểm"}</p>
              </li>)}
            </ul>}
            {event.allowed.flag && <details className="mt-3">
              <summary className="cursor-pointer font-semibold text-action">Ghi xác nhận trùng</summary>
              <form method="post" onSubmit={(e) => review("/flag-duplicate", e)} className="mt-3 space-y-3">
                <OriginalEventField event={event} />
                <label className="block space-y-1 text-sm font-semibold">Lý do liên kết<textarea className={field} name="reason" required maxLength={500} /></label>
                <button className={button} disabled={pending}>Xác nhận trùng</button>
              </form>
            </details>}
          </section>
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Xác minh sự kiện</h2>
            {event.allowed.start && <button className={button} disabled={pending} onClick={() =>
              void change("/start-verification", jsonRequest("POST", { expectedVersion: event.version }))}>Bắt đầu xác minh</button>}
            {event.allowed.submit && <form method="post" onSubmit={(e) => review("/verifications", e)} className="space-y-3">
              <label className="block space-y-1 text-sm font-semibold">Kết luận<select className={field} name="result" value={result} onChange={(e) => setResult(e.target.value)}>
                {reviewResults.map((key) => <option key={key} value={key}>{states[key]}</option>)}
              </select></label>
              {result === "VERIFIED" && <>
                <label className="block space-y-1 text-sm font-semibold">Phân loại nghi vấn<select name="violationTypeId" className={field} required defaultValue="">
                  <option value="">{catalog ? "Chọn phân loại" : "Đang tải phân loại…"}</option>
                  {catalog?.data?.data.types.map((type) => <option value={type.id} key={type.id}>{type.name}</option>)}
                </select></label>
                {catalog?.error && <p className="text-danger" role="alert">{catalog.error}</p>}
                {!!event.warnings.length && <label className="block space-y-1 text-sm font-semibold">Lý do loại trừ nghi trùng
                  <textarea className={field} name="duplicateResolutionReason" required maxLength={500} />
                </label>}
              </>}
              {result === "DUPLICATE" && <OriginalEventField event={event} />}
              <label className="block space-y-1 text-sm font-semibold">Lý do kết luận<textarea className={field} name="reason" required maxLength={500} /></label>
              <button className={button} disabled={pending}>Ghi kết luận</button>
            </form>}
            {event.allowed.reopen && <form method="post" onSubmit={(e) => review("/reopen-verification", e)} className="space-y-3">
              <label className="block space-y-1 text-sm font-semibold">Lý do mở lại<textarea className={field} name="reason" required maxLength={500} /></label>
              <button className={button} disabled={pending}>Mở lại xác minh</button>
            </form>}
            {!event.allowed.submit && !event.allowed.start && !event.allowed.reopen &&
              <p className="text-sm text-muted">Hiện không có thao tác xác minh phù hợp với vai trò và trạng thái bản ghi.</p>}
          </section>
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Lịch sử kết luận</h2>
            {!event.verifications.length && <p className="text-sm text-muted">Chưa có kết luận xác minh.</p>}
            <ol className="space-y-3">
              {event.verifications.map((row) => <li key={row.id} className="border-l-2 border-accent pl-3 text-sm">
                <p className="font-semibold">Lần {row.revision} · {states[row.result]}</p>
                <p className="text-muted">{row.reviewer.displayNameMock} · {dateLabel(row.createdAt)}</p>
                {row.violationType && <p>{row.violationType.name}</p>}
                <p className="wrap-anywhere">{row.reason}</p>
                {row.duplicateResolutionReason && <p className="wrap-anywhere text-muted">Loại trừ nghi trùng · {row.duplicateResolutionReason}</p>}
              </li>)}
            </ol>
          </section>
        </div>
      </div>
    </>}
  </main>;
}
