"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { displayCopy } from "../ui-copy";
import { citizenPaymentStates } from "../v2/status-copy";
import { button, errorMessage, field, intakeApi, IntakeApiError, jsonRequest, link, localDate, timestamp, useIntake } from "../intake/client";
import { caseDateLabel, type ComplianceDetail } from "./client";

const headings = { record: "Ghi nhận nộp phạt", verify: "Xác minh chấp hành", reject: "Từ chối chứng từ", close: "Đóng hồ sơ" };
const success = { record: "Đã ghi nhận chứng từ nộp phạt.", verify: "Đã xác nhận chấp hành nộp phạt.",
  reject: "Đã từ chối chứng từ.", close: "Đã đóng hồ sơ hoàn tất chấp hành." };
const statuses = { RECORDED: "Đã ghi nhận · Chờ xác minh", VERIFIED: "Đã xác minh chấp hành", REJECTED: "Đã từ chối" };
const formatMoney = new Intl.NumberFormat("vi-VN");
const amount = (value: number) => formatMoney.format(value) + " đồng";
const date = (value: string) => caseDateLabel(value);
type Action = keyof typeof headings;

export function CompliancePanel({ casePath, onCaseChanged, v2 = false }: {
  casePath: string; onCaseChanged: (message: string) => void; v2?: boolean;
}) {
  const actionTitles = v2 ? { ...headings, verify: "Xác nhận nộp phạt" } : headings;
  const receiptStates = v2 ? citizenPaymentStates : statuses;
  const titleId = useId();
  const dialogId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<{ fingerprint: string; key: string }>(null);
  const inFlight = useRef(false);
  const [revision, reload] = useState(0);
  const [before, setBefore] = useState<number>();
  const [edit, setEdit] = useState<{ action: Action; recordId?: string }>();
  const [receiptCode, setReceiptCode] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [paidAt, setPaidAt] = useState("");
  const defaultPaidAt = useRef<{ input: string; iso: string } | null>(null);
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState("");
  const [stale, setStale] = useState(false);
  const [pending, setPending] = useState(false);
  const view = useIntake<ComplianceDetail>(casePath + "/compliance-records" + (before ? "?before=" + before : ""), revision);
  const data = view?.data?.data;
  const latest = data?.latest;
  const action = edit?.action;
  const sameRecord = latest && latest.id === edit?.recordId;
  const canSubmit = action === "record" ? data?.canRecord :
    sameRecord && (action === "close" ? data?.canClose : data?.canReview);

  function open(next: Action) {
    if (!data) return;
    setEdit({ action: next, recordId: latest?.id });
    setFailure("");
    setStale(false);
    if (next === "record") {
      const compactNumber = data.decision.number.replace(/[^A-Z0-9-]/gi, "").replace(/^(?:QD-HN-|DEMO-QD-)/i, "").slice(0, 20).toUpperCase();
      setReceiptCode(v2 ? "BL-HN-" + (compactNumber || "01") : "");
      setPaidAmount(String(data.decision.fineAmount));
      const now = Date.now();
      const receivedAt = Date.parse(data.decision.receivedAt);
      const dueAt = Date.parse(data.decision.dueAt);
      if (now >= receivedAt && now <= dueAt) {
        const exactIso = new Date(Math.max(now, receivedAt)).toISOString();
        const inputVal = localDate(exactIso);
        defaultPaidAt.current = { input: inputVal, iso: exactIso };
        setPaidAt(inputVal);
      } else {
        defaultPaidAt.current = null;
        setPaidAt("");
      }
      setNotes(v2 ? "Đã tiếp nhận và đối chiếu biên lai nộp phạt tại đơn vị." : "");
    }
    setReason("");
    dialog.current?.showModal();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || !action || !canSubmit || stale || inFlight.current) return;
    const versions = { expectedVersion: data.caseVersion, expectedDecisionVersion: data.decision.version };
    let path: string;
    let payload: object;
    if (action === "record") {
      path = "/decisions/" + data.decision.id + "/compliance-records";
      const resolvedPaidAt = defaultPaidAt.current && paidAt === defaultPaidAt.current.input
        ? defaultPaidAt.current.iso
        : timestamp(paidAt);
      payload = { ...versions, receiptCode, paidAmount: Number(paidAmount), paidAt: resolvedPaidAt, notes };
    } else {
      if (!latest) return;
      const expectedRevision = latest.revision;
      if (action === "close") {
        path = casePath + "/transitions";
        payload = { ...versions, expectedRevision, action: "CLOSE_COMPLIED", decisionId: data.decision.id, recordId: latest.id };
      } else {
        path = "/compliance-records/" + latest.id + "/verify";
        payload = { ...versions, expectedRevision, outcome: action === "verify" ? "VERIFIED" : "REJECTED",
          ...(action === "reject" && { reason }) };
      }
    }
    const options = jsonRequest("POST", payload);
    const fingerprint = JSON.stringify([path, options.body]);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
    options.headers = { ...options.headers, "Idempotency-Key": retry.current.key };
    inFlight.current = true;
    setPending(true);
    setFailure("");
    try {
      await intakeApi(path, options);
      retry.current = null;
      dialog.current?.close();
      onCaseChanged(v2 && action === "verify" ? "Đã xác nhận nộp phạt. Có thể đóng hồ sơ." : success[action]);
    } catch (error) {
      setFailure(errorMessage(error));
      setStale(error instanceof IntakeApiError && error.status === 409);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <>
    {(!view || view.error || view.data?.block || data) && <section aria-labelledby={titleId}
      className="space-y-3 rounded-md border border-outline p-3 text-sm sm:p-4">
      <h3 id={titleId} className="font-semibold">{v2 ? "Chấp hành nộp phạt" : "Chấp hành mô phỏng"}</h3>
      {!view && <p role="status">Đang tải chứng từ chấp hành…</p>}
      {view?.error && <div role="alert"><p className="text-danger">{view.error}</p>
        <button type="button" className={link} onClick={() => reload(revision + 1)}>Tải lại chứng từ</button></div>}
      {view?.data?.block && <p>{displayCopy(view.data.block)}</p>}
      {data && <>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div className="min-w-0"><dt className="text-muted">Số quyết định</dt><dd className="wrap-anywhere">{data.decision.number}</dd></div>
          <div><dt className="text-muted">{v2 ? "Mức phải nộp" : "Mức phải nộp mô phỏng"}</dt><dd className="font-semibold">{amount(data.decision.fineAmount)}</dd></div>
          <div className="min-w-0"><dt className="text-muted">Người nộp theo quyết định</dt>
            <dd className="wrap-anywhere">{data.decision.driverNameMock}</dd></div>
          <div><dt className="text-muted">Đã giao quyết định</dt><dd>{date(data.decision.receivedAt)}</dd></div>
          <div><dt className="text-muted">{v2 ? "Hạn chấp hành" : "Hạn chấp hành mô phỏng"}</dt><dd>{date(data.decision.dueAt)}</dd></div>
          {data.closedAt && <div><dt className="text-muted">Đã đóng hồ sơ</dt><dd>{date(data.closedAt)}</dd></div>}
        </dl>
        {!latest && <p className="text-muted">{v2 ? "Chưa có chứng từ nộp phạt. Ghi nhận biên lai để xác nhận và đóng hồ sơ." : "Chưa có chứng từ chấp hành."}</p>}
        {latest && <p role="status" className="font-semibold" data-testid={v2 ? "staff-payment-state" : undefined}>{receiptStates[latest.status]}</p>}
        {data.records.length > 0 && <ol aria-label="Lịch sử chứng từ" className="space-y-2">
          {data.records.map((record) => <li key={record.id} className="space-y-1 rounded-md border border-outline p-3 wrap-anywhere">
            <p className="font-semibold">{record.receiptCode} · {amount(record.paidAmount)}</p>
            <p>Lần {record.revision} · {record.status === "RECORDED" && record.id !== latest?.id ? "Đã thay thế" : receiptStates[record.status]}</p>
            <p>Ngày giờ nộp {date(record.paidAt)}</p>
            <p>{record.notes}</p>
            <p className="text-muted">
              {v2 ? "Người nộp" : "Ghi nhận bởi"}{" "}
              {record.recordedBy.displayNameMock.startsWith("sim.payer.")
                ? data.decision.driverNameMock
                : record.recordedBy.displayNameMock}{" "}
              · {date(record.recordedAt)}
            </p>
            {record.review && <>
              <p>{record.review.outcome === "VERIFIED" ? "Xác minh bởi" : "Từ chối bởi"} {record.review.reviewedBy.displayNameMock} · {date(record.review.reviewedAt)}</p>
              {record.review.reason && <p>Lý do từ chối · {record.review.reason}</p>}
            </>}
          </li>)}
        </ol>}
        {(before || data.nextBefore) && <div className="flex flex-wrap gap-3">
          {before && <button className={link} type="button" onClick={() => setBefore(undefined)}>Chứng từ mới nhất</button>}
          {data.nextBefore && <button className={link} type="button" onClick={() => setBefore(data.nextBefore!)}>Chứng từ cũ hơn</button>}
        </div>}
        {data.closeBlock && <p className="text-danger">{displayCopy(data.closeBlock)}</p>}
        {!before && <div className="flex flex-wrap gap-2">
          {data.canRecord && <button className={button} type="button" onClick={() => open("record")}>
            {latest ? "Ghi nhận chứng từ thay thế" : headings.record}
          </button>}
          {data.canReview && <>
            <button className={button} type="button" onClick={() => open("verify")}>{actionTitles.verify}</button>
            {!v2 && <button className={link} type="button" onClick={() => open("reject")}>{headings.reject}</button>}
          </>}
          {data.canClose && <button className={button} type="button" onClick={() => open("close")}>{headings.close}</button>}
        </div>}
      </>}
    </section>}
    <dialog ref={dialog} aria-labelledby={dialogId} onCancel={(event) => { if (pending) event.preventDefault(); }}
      className="m-auto max-h-[90dvh] overscroll-contain w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border border-outline bg-surface p-5 text-ink backdrop:bg-black/45">
      <h3 id={dialogId} className="font-semibold">{action && actionTitles[action]}</h3>
      <form className="space-y-3 text-sm" onSubmit={submit} aria-busy={pending}>
        {data && <p className="wrap-anywhere">{data.decision.number} · {data.decision.driverNameMock} · {amount(data.decision.fineAmount)}</p>}
        {action === "record" && <>
          <label className="block">{v2 ? "Mã biên lai (ví dụ: BL-HN-HS-01)" : "Mã chứng từ tổng hợp"}
            <input className={field} name="receiptCode" autoComplete="off" spellCheck={false} required maxLength={45} placeholder={v2 ? "BL-HN-…" : "DEMO-…"} value={receiptCode} onChange={(event) => setReceiptCode(event.target.value)} />
          </label>
          <label className="block">Số tiền đã nộp (đồng)
            <input type="number" className={field} name="paidAmount" autoComplete="off" inputMode="numeric" required min={1} step={1} value={paidAmount} onChange={(event) => setPaidAmount(event.target.value)} />
          </label>
          <label className="block">{v2 ? "Ngày giờ nộp" : "Ngày giờ nộp (giờ Việt Nam)"}
            <input type="datetime-local" className={field} name="paidAt" autoComplete="off" required value={paidAt} onChange={(event) => setPaidAt(event.target.value)} />
          </label>
          <label className="block">{v2 ? "Ghi chú tiếp nhận chứng từ" : "Ghi chú nguồn chứng từ tổng hợp"}
            <textarea className={field} required maxLength={500} rows={2} name="notes" autoComplete="off" value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
        </>}
        {action === "verify" && <p>Xác nhận chứng từ lần {latest?.revision} đã hoàn thành nghĩa vụ nộp phạt theo quyết định.</p>}
        {action === "reject" && <label className="block">Lý do từ chối
          <textarea className={field} required maxLength={500} rows={2} name="reason" autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>}
        {action === "close" && <p>Hồ sơ sẽ chuyển sang Hoàn tất chấp hành và kết thúc các phân công đang mở.</p>}
        {failure && <p role="alert" className="text-danger">{failure}</p>}
        {action && action !== "record" && data && !sameRecord && <p role="status">Chứng từ đã thay đổi. Mở lại thao tác để xem bản mới.</p>}
        <div className="flex flex-wrap gap-3">
          <button className={button} disabled={pending || stale || !canSubmit}>{pending ? "Đang lưu…" : "Xác nhận"}</button>
          {stale && <button className={link} type="button" disabled={pending || !view} onClick={() => {
            reload(revision + 1);
            setStale(false);
            setFailure("");
          }}>Tải lại điều kiện</button>}
          <button className={link} type="button" disabled={pending} onClick={() => dialog.current?.close()}>Hủy</button>
        </div>
      </form>
    </dialog>
  </>;
}
