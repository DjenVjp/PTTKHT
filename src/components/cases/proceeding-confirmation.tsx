"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ADMIN_REFERENCE_HTML_PATTERN } from "../../shared/admin-codes";
import { displayCopy } from "../ui-copy";
import { button, errorMessage, field, intakeApi, IntakeApiError, jsonRequest, link, vehicles } from "../intake/client";
import { caseDateLabel, type InternalDraft } from "./client";

type Confirmation = NonNullable<InternalDraft["data"]["confirmation"]>;
type CaseFacts = NonNullable<InternalDraft["meta"]["confirmation"]>["caseFacts"];
const label = "block space-y-1 text-sm font-semibold";

function CaseFactsSummary({ facts }: { facts: CaseFacts }) {
  return <dl className="space-y-2 text-sm">
    <div><dt className="font-semibold">Hồ sơ và phương tiện</dt>
      <dd>{facts.caseNumber} · {vehicles[facts.vehicleType]} · {facts.plateObserved}</dd></div>
    <div><dt className="font-semibold">Vi phạm ghi trong hồ sơ</dt>
      <dd className="wrap-anywhere">{facts.violationName} · {facts.locationText} · {caseDateLabel(facts.occurredAt)}</dd></div>
  </dl>;
}

export function ConfirmedProceeding({ confirmation, v2 = false }: { confirmation: Confirmation; v2?: boolean }) {
  const { snapshot, confirmedAt, revision } = confirmation;
  return <div className="space-y-3 rounded-md border border-outline p-3">
    <p className="font-semibold">{v2 ? `Đã xác nhận biên bản · Phiên bản ${revision}` : `Đã xác nhận mô phỏng · Phiên bản ${revision}`}</p>
    <CaseFactsSummary facts={snapshot} />
    <dl className="space-y-2 text-sm">
      <div><dt className="font-semibold">Người lập và xác nhận</dt><dd>{snapshot.preparerNameMock}</dd></div>
      <div><dt className="font-semibold">Thời điểm lập và xác nhận</dt><dd className="tabular-nums">{caseDateLabel(confirmedAt)}</dd></div>
      <div><dt className="font-semibold">{v2 ? "Người điều khiển" : "Người điều khiển mô phỏng"}</dt>
        <dd className="wrap-anywhere">{snapshot.driverNameMock} · {snapshot.driverReference}</dd>
        <dd className="wrap-anywhere">{snapshot.driverIdentification}</dd></div>
      <div><dt className="font-semibold">Địa điểm lập biên bản</dt>
        <dd className="wrap-anywhere">{snapshot.preparedAtLocation} · {snapshot.preparationReason}</dd></div>
      <div><dt className="font-semibold">Ý kiến người điều khiển</dt>
        <dd className="whitespace-pre-wrap wrap-anywhere">{snapshot.driverStatement}</dd></div>
    </dl>
    <p className="text-sm">{v2 ? "Người điều khiển có mặt, hợp tác; hai bên đã ký và đã giao một bản biên bản." : "Người điều khiển có mặt, hợp tác. Hai bên đã ký và một bản đã được giao theo mô phỏng."}</p>
  </div>;
}

export function ProceedingConfirmation({ draft, endpoint, busy, onConfirmed, v2 = false }: {
  draft: InternalDraft; endpoint: string; busy: boolean; onConfirmed: () => void; v2?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(false);
  const retry = useRef<{ body: string; key: string }>(null);
  const heading = useId();
  const [latest, setLatest] = useState(draft);
  const [opened, setOpened] = useState(false);
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const available = latest.meta.confirmation;

  useEffect(() => {
    if (opened && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [opened]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || busy || conflict || !available || available.block) return;
    const form = new FormData(event.currentTarget);
    const body = {
      expectedVersion: latest.meta.caseVersion, expectedRevision: latest.data.revision,
      driverNameMock: form.get("driverNameMock"), driverReference: form.get("driverReference"),
      driverIdentification: form.get("driverIdentification"), preparedAtLocation: form.get("preparedAtLocation"),
      preparationReason: form.get("preparationReason"), driverStatement: form.get("driverStatement"),
      driverPresentAndCooperating: form.has("driverPresentAndCooperating"),
      preparerSigned: form.has("preparerSigned"), driverSigned: form.has("driverSigned"), copyDelivered: form.has("copyDelivered"),
    };
    const payload = JSON.stringify(body);
    if (retry.current?.body !== payload) retry.current = { body: payload, key: crypto.randomUUID() };
    const options = jsonRequest("POST", body);
    options.headers = { ...options.headers, "Idempotency-Key": retry.current.key };
    request.current = true;
    setPending(true);
    setError("");
    try {
      await intakeApi(endpoint + "/confirm", options);
      dialog.current?.close();
      onConfirmed();
    } catch (failure) {
      setError(errorMessage(failure));
      setConflict(failure instanceof IntakeApiError && failure.status === 409);
    } finally {
      request.current = false;
      setPending(false);
    }
  }

  async function refresh() {
    if (request.current) return;
    request.current = true;
    setPending(true);
    try {
      const current = await intakeApi<InternalDraft>(endpoint);
      if (current.data.confirmation) {
        dialog.current?.close();
        onConfirmed();
        return;
      }
      setLatest(current);
      setConflict(false);
      setError(current.meta.confirmation?.block ?? (current.meta.confirmation ? "" : "Bạn không còn được giao xác nhận biên bản này."));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      request.current = false;
      setPending(false);
    }
  }

  if (!draft.meta.confirmation) return null;
  const block = draft.meta.confirmation.block;
  if (block) return <p className="text-sm text-muted">{displayCopy(block)}</p>;
  return <>
    <button type="button" className={button} disabled={busy} onClick={() => setOpened(true)}>
      Chuẩn bị xác nhận
    </button>
    <dialog ref={dialog} aria-labelledby={heading} onCancel={(event) => { if (pending) event.preventDefault(); }}
      onClose={() => setOpened(false)}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-lg border border-outline bg-surface p-5 text-ink backdrop:bg-black/45">
      {opened && <form className="space-y-4" aria-busy={pending} onSubmit={(event) => void submit(event)}>
        <h4 id={heading} className="text-lg font-semibold">{v2 ? "Xác nhận biên bản vi phạm" : "Xác nhận biên bản mô phỏng"}</h4>
        <p className="text-sm">Kiểm tra phiên bản và chứng cứ trước khi xác nhận. Biên bản sẽ chỉ có thể xem sau khi lưu.</p>
        <div className="space-y-2 rounded-md border border-outline p-3">
          {available && <CaseFactsSummary facts={available.caseFacts} />}
          <p className="text-sm font-semibold">Phiên bản {latest.data.revision} · {latest.data.current.evidence.length} chứng cứ</p>
          <p className="whitespace-pre-wrap wrap-anywhere text-sm">{latest.data.current.content}</p>
        </div>
        <fieldset disabled={pending} className="space-y-3">
          <legend className="font-semibold">{v2 ? "Thông tin người điều khiển và lập biên bản" : "Thông tin mô phỏng"}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>{v2 ? "Họ tên người điều khiển" : "Tên người điều khiển mô phỏng"}
              <input className={field} name="driverNameMock" maxLength={120} required />
            </label>
            <label className={label}>{v2 ? "Mã định danh người điều khiển" : "Mã người điều khiển mô phỏng"}
              <input className={field} name="driverReference" maxLength={45} pattern={ADMIN_REFERENCE_HTML_PATTERN} placeholder={v2 ? "ND-HN-001" : "DEMO-V2-…"} required />
            </label>
          </div>
          <label className={label}>Nguồn xác định người điều khiển
            <input className={field} name="driverIdentification" maxLength={300}
              defaultValue={v2 ? "Đối chiếu trực tiếp giấy tờ người điều khiển có mặt tại buổi làm việc." : undefined} required />
          </label>
          <label className={label}>Địa điểm lập biên bản
            <input className={field} name="preparedAtLocation" maxLength={160}
              defaultValue={draft.meta.confirmation.suggestedLocation} required />
          </label>
          <label className={label}>Lý do lập tại địa điểm này
            <input className={field} name="preparationReason" maxLength={300}
              defaultValue={v2 ? "Lập biên bản tại trụ sở đơn vị sau khi người điều khiển đến làm việc theo thông báo." : undefined} required />
          </label>
          <label className={label}>Ý kiến người điều khiển
            <textarea className={field} name="driverStatement" maxLength={800} rows={2}
              defaultValue={v2 ? "Đã xem hình ảnh ghi nhận vi phạm và thống nhất với nội dung biên bản." : undefined} required />
          </label>
          <div className="space-y-2 text-sm">
            <label className="flex items-start gap-2"><input type="checkbox" name="driverPresentAndCooperating" required />
              Người điều khiển có mặt và hợp tác</label>
            <label className="flex items-start gap-2"><input type="checkbox" name="preparerSigned" required />
              {v2 ? "Người lập biên bản đã ký" : "Người lập đã ký mô phỏng"}</label>
            <label className="flex items-start gap-2"><input type="checkbox" name="driverSigned" required />
              {v2 ? "Người điều khiển đã ký" : "Người điều khiển đã ký mô phỏng"}</label>
            <label className="flex items-start gap-2"><input type="checkbox" name="copyDelivered" required />
              {v2 ? "Đã giao một bản biên bản cho người điều khiển" : "Đã giao một bản mô phỏng cho người điều khiển"}</label>
          </div>
        </fieldset>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap items-center gap-4">
          <button className={button} disabled={busy || pending || conflict || !available || Boolean(available.block)}>
            {pending && !conflict ? "Đang lưu…" : "Xác nhận biên bản"}
          </button>
          {conflict && <button type="button" className={link} disabled={pending} onClick={() => void refresh()}>
            Tải bản mới để đối chiếu
          </button>}
          <button type="button" className={link} disabled={pending} onClick={() => dialog.current?.close()}>Hủy xác nhận</button>
        </div>
      </form>}
    </dialog>
  </>;
}
