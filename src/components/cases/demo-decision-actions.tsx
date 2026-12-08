"use client";

import { useRef, useState } from "react";
import { displayCopy } from "../ui-copy";
import { button, field, link } from "../intake/client";
import { caseDateLabel, type DecisionDraftDetail } from "./client";

const money = new Intl.NumberFormat("vi-VN");
const date = (value: string) => caseDateLabel(value);
const modal = "m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-lg border border-outline bg-surface p-5 text-ink backdrop:bg-black/45";

export function DemoDecisionActions({ response, v2 = false, pending, failure, onCommand, reload }: {
  response: DecisionDraftDetail; v2?: boolean; pending: boolean; failure: string; reload: () => void;
  onCommand: (command: "issue" | "delivery", payload: object, success: string) => Promise<boolean>;
}) {
  const [checked, setChecked] = useState(false);
  const [notes, setNotes] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const { issued } = response.data;
  const { preview, canDeliver, issueBlock, caseVersion } = response.meta;
  const details = issued?.snapshot ?? preview;
  if (!details && !issueBlock) return null;

  const canIssue = !!preview && !issueBlock && !issued;
  const delivery = issued?.delivery;

  async function submit() {
    if (pending || caseVersion === null) return;
    const versions = { expectedVersion: response.data.version, expectedCaseVersion: caseVersion };
    if (issued) {
      if (canDeliver && checked && await onCommand("delivery", { ...versions, receiptConfirmed: true, notes },
        v2 ? "Đã ghi nhận giao trực tiếp quyết định." : "Đã ghi nhận giao trực tiếp quyết định mô phỏng.")) dialog.current?.close();
    } else if (preview && canIssue && await onCommand("issue", {
      ...versions, penaltyRuleId: preview.basis.ruleId, penaltyRuleRevision: preview.basis.revision,
      proceedingRecordId: preview.proceeding.id, proceedingRevision: preview.proceeding.revision, driverReference: preview.driverReference,
    }, v2 ? "Đã ban hành quyết định. Hồ sơ chuyển sang Chờ chấp hành." : "Đã ban hành quyết định mô phỏng. Hồ sơ chuyển sang Chờ chấp hành.")) dialog.current?.close();
  }

  return <section className="space-y-3 rounded-md border border-outline p-3 text-sm" aria-label={v2 ? "Ban hành và giao quyết định" : "Ban hành và giao quyết định mô phỏng"}>
    {details && <>
      <h5 className="font-semibold">{issued ? issued.number : "Nội dung dự kiến ban hành"}</h5>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <div className="min-w-0"><dt className="text-muted">Người điều khiển</dt>
          <dd className="wrap-anywhere">{details.driverNameMock}</dd></div>
        <div className="min-w-0"><dt className="text-muted">Phương tiện</dt><dd className="wrap-anywhere">Ô tô · {details.plateObserved}</dd></div>
        <div><dt className="text-muted">Hành vi</dt><dd>Chạy {details.basis.measuredSpeed} km/h tại đoạn giới hạn {details.basis.speedLimit} km/h</dd></div>
        <div className="min-w-0"><dt className="text-muted">Thời điểm và địa điểm</dt>
          <dd className="wrap-anywhere">{date(details.occurredAt)} · {details.locationText}</dd></div>
        <div className="min-w-0"><dt className="text-muted">{v2 ? "Biên bản đã xác nhận" : "Biên bản đã xác nhận mô phỏng"}</dt>
          <dd className="wrap-anywhere">{details.proceeding.reference}{!v2 && ` · Phiên bản ${details.proceeding.revision}`}</dd></div>
        <div><dt className="text-muted">{v2 ? "Mức phạt" : "Mức phạt mô phỏng"}</dt><dd className="font-semibold">{money.format(details.fineAmount)} đồng</dd>
          <dd>Khung tham chiếu {money.format(details.basis.minFine)}–{money.format(details.basis.maxFine)} đồng</dd></div>
        {!issued && <div><dt className="text-muted">Số quyết định dự kiến</dt><dd className="wrap-anywhere">{details.number}</dd></div>}
        <div className="min-w-0 sm:col-span-2"><dt className="text-muted">Căn cứ tham chiếu</dt>
          <dd className="wrap-anywhere">{displayCopy(details.basis.title)} · {details.basis.citation}, {details.basis.documentCode} · Phiên bản {details.basis.revision}</dd>
          <dd className="wrap-anywhere">{details.basis.sources.map(displayCopy).join(" · ")}</dd></div>
        {issued && <div className="min-w-0 sm:col-span-2"><dt className="text-muted">Người và thời điểm ban hành</dt>
          <dd className="wrap-anywhere">{issued.snapshot.issuerName} · {issued.snapshot.orgUnitName} · {date(issued.issuedAt)}</dd></div>}
      </dl>
      {issued && <p className="whitespace-pre-wrap wrap-anywhere">{details.content}</p>}
      {delivery ? <dl className="space-y-1 border-t border-outline pt-2">
        <div><dt className="text-muted">Người giao và người nhận trực tiếp</dt>
          <dd className="wrap-anywhere">{delivery.snapshot.deliveredBy} → {delivery.snapshot.driverNameMock} · {delivery.snapshot.location}</dd></div>
        <div><dt className="text-muted">Thời điểm nhận quyết định</dt><dd>{date(delivery.receivedAt)}</dd></div>
        <div><dt className="text-muted">{v2 ? `Hạn chấp hành (${details.basis.complianceDays} ngày từ lúc nhận)` : `Mốc chấp hành mô phỏng (${details.basis.complianceDays} ngày từ lúc nhận)`}</dt>
          <dd className="font-semibold">{date(delivery.snapshot.dueAt)}</dd></div>
        {delivery.snapshot.notes && <div><dt className="text-muted">Ghi chú giao</dt><dd className="wrap-anywhere">{delivery.snapshot.notes}</dd></div>}
      </dl> : issued && <p>Chưa ghi nhận giao trực tiếp. Mốc chấp hành sẽ hiển thị sau khi ghi nhận người nhận.</p>}
    </>}
    {issueBlock && <p className="text-muted">{displayCopy(issueBlock)}</p>}
    {(canIssue || canDeliver) && <button className={button} type="button" disabled={pending} onClick={() => {
      setChecked(false);
      setNotes("");
      dialog.current?.showModal();
    }}>{issued ? "Ghi nhận giao quyết định" : (v2 ? "Ban hành quyết định" : "Ban hành quyết định mô phỏng")}</button>}
    <dialog ref={dialog} className={modal} aria-labelledby="demo-decision-confirm" onCancel={(event) => { if (pending) event.preventDefault(); }}>
      <h5 id="demo-decision-confirm" className="font-semibold">{issued ? "Ghi nhận giao trực tiếp" : (v2 ? "Xác nhận ban hành quyết định" : "Xác nhận ban hành mô phỏng")}</h5>
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        {issued ? <>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" required checked={checked}
            onChange={(event) => setChecked(event.target.checked)} />
            {issued.snapshot.driverNameMock} đã nhận trực tiếp quyết định {issued.number} tại {issued.snapshot.proceeding.location}.</label>
          <label className="block">Ghi chú giao (tùy chọn)
            <textarea className={field} rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
        </> : <>
          {preview && <p className="wrap-anywhere"><strong>{preview.number}</strong> · {preview.driverNameMock} · {money.format(preview.fineAmount)} đồng</p>}
          <p>Hồ sơ sẽ chuyển sang Chờ chấp hành. Quyết định lưu sau khi xác nhận chỉ có thể xem.</p>
        </>}
        {failure && <p role="alert" className="text-danger">{failure}</p>}
        <div className="flex flex-wrap gap-3">
          <button className={button} disabled={pending || (issued ? !canDeliver || !checked : !canIssue)}>
            {pending ? "Đang lưu…" : issued ? "Xác nhận đã giao" : "Xác nhận ban hành"}
          </button>
          {failure && <button className={link} type="button" disabled={pending} onClick={() => { dialog.current?.close(); reload(); }}>
            Tải lại điều kiện
          </button>}
          <button className={link} type="button" disabled={pending} onClick={() => dialog.current?.close()}>Hủy</button>
        </div>
      </form>
    </dialog>
  </section>;
}
