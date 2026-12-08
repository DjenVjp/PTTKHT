"use client";

import { useRef, useState, type FormEvent } from "react";
import type { ContactChannel, ContactOutcome } from "../../../.local/prisma-client/enums";
import { ADMIN_REFERENCE_HTML_PATTERN } from "../../shared/admin-codes";
import { noPenaltyBasis, noPenaltyBasisLabel } from "../../shared/no-penalty";
import { displayCopy } from "../ui-copy";
import { button, card, errorMessage, field, intakeApi, jsonRequest, link, useIntake } from "../intake/client";
import { caseDateLabel, type Proceedings } from "./client";
import { DecisionDraftPanel } from "./decision-draft-panel";
import { CompliancePanel } from "./compliance-panel";
import { ProceedingDraftDetail, ProceedingDraftEditor, procedures } from "./proceeding-draft";

const channels = { SIMULATED_DESK: "Tại điểm tiếp nhận", SIMULATED_PHONE: "Qua điện thoại" } satisfies Record<ContactChannel, string>;
const outcomes = { RESPONSE_RECORDED: "Đã tiếp nhận phản hồi", INFORMATION_PROVIDED: "Đã cung cấp thông tin" } satisfies Record<ContactOutcome, string>;
const label = "block space-y-1 text-sm font-semibold";

function Choice({ title, options, value, onChange }: {
  title: string; options: Record<string, string>; value: string; onChange: (value: string) => void;
}) {
  return <label className={label}>{title}
    <select className={field} value={value} onChange={(event) => onChange(event.target.value)} required>
      <option value="">Chọn một mục</option>
      {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  </label>;
}

export function ProceedingPanel({ caseId, onCaseChanged, demoPublications, decisionDraftAvailable, complianceAvailable, draftId, onDraftSelected, v2 = false, v2CaseNumber }: {
  v2?: boolean; v2CaseNumber?: string;
  caseId: string; onCaseChanged: (message: string) => void; demoPublications?: boolean;
  decisionDraftAvailable?: boolean; complianceAvailable?: boolean;
  draftId?: string; onDraftSelected: (recordId: string | undefined) => void;
}) {
  const [revision, revise] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [channel, setChannel] = useState(v2 ? "SIMULATED_DESK" : "");
  const [outcome, setOutcome] = useState(v2 ? "RESPONSE_RECORDED" : "");
  const [contactReference, setContactReference] = useState(v2CaseNumber ? "LH-HN-" + v2CaseNumber : "");
  const [evidenceId, setEvidenceId] = useState("");
  const [proposalReason, setProposalReason] = useState("");
  const [approvalReason, setApprovalReason] = useState("");
  const [reviewing, setReviewing] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const retry = useRef<{ body: string; key: string }>(null);
  const casePath = "/cases/" + caseId;
  const recordPath = casePath + "/proceeding-records";
  const state = useIntake<Proceedings>(recordPath + "?page=" + pageNumber, revision);
  const response = state?.data;
  const closure = response?.meta.noPenalty;
  const reviewBlock = closure?.proposal?.id === reviewing ? closure?.closeBlock : "Đề xuất đã thay đổi. Mở lại để xem bản mới.";
  const reload = () => revise((value) => value + 1);

  async function write(path: string, payload: object, success: string, reset?: () => void) {
    if (pending || !response) return;
    const options = jsonRequest("POST", { ...payload, expectedVersion: response.meta.caseVersion });
    const body = JSON.stringify([path, options.body]);
    if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() };
    options.headers = { ...options.headers, "Idempotency-Key": retry.current.key };
    setPending(true);
    setMessage("");
    try {
      await intakeApi(path, options);
      reset?.();
      reload();
      onCaseChanged(success);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!response || response.meta.startBlock) return;
    return write(casePath + "/transitions", {
      action: "START_RESOLUTION", contact: { channel, outcome, referenceMock: contactReference },
    }, "Đã ghi nhận liên hệ và bắt đầu giải quyết.");
  }

  function draftSaved(recordId: string, message: string) {
    onDraftSelected(recordId);
    onCaseChanged(message);
  }

  function evidenceReference(id: string | null, revision: number | null) {
    if (!id || revision === null) return null;
    const name = "Chứng cứ phiên bản " + revision;
    return closure?.canReadEvidence ?
      <a className={link} href={"/api/v1/evidence/" + id + "/download"}>{name}</a> : name;
  }

  return <section className={card + " space-y-4"} aria-labelledby="resolution-heading">
    <h2 id="resolution-heading" className="text-lg font-semibold">Giải quyết hồ sơ</h2>
    {!state && <p role="status" className="text-sm text-muted">Đang tải lịch sử giải quyết…</p>}
    {(state?.error || (message && !reviewing)) && <div role="alert" className="space-y-2 text-sm">
      <p className="text-danger">{state?.error || (!reviewing && message)}</p>
      <button type="button" className={link} onClick={() => { setMessage(""); reload(); }}>Tải lại dữ liệu</button>
    </div>}
    {response && <>
      {response.meta.issueBlock && <p className="rounded-md border border-outline px-3 py-2 text-sm" data-testid="decision-block">
        {displayCopy(response.meta.issueBlock.message)}
      </p>}
      {response.meta.startBlock === null && <form className="space-y-3" autoComplete="off" aria-busy={pending} onSubmit={(event) => void saveContact(event)}>
        <h3 className="font-semibold">Ghi nhận liên hệ</h3>
        <Choice title="Kênh liên hệ" options={channels} value={channel} onChange={setChannel} />
        <Choice title="Kết quả liên hệ" options={outcomes} value={outcome} onChange={setOutcome} />
        <label className={label}>Mã liên hệ
          <input name="contactReference" className={field} value={contactReference} onChange={(event) => setContactReference(event.target.value)}
            spellCheck={false} required maxLength={45} pattern={ADMIN_REFERENCE_HTML_PATTERN} placeholder={v2 ? "LH-HN-HS-01" : "DEMO-LH-01…"} />
        </label>
        <button className={button} disabled={pending}>{pending ? "Đang lưu…" : "Ghi nhận và bắt đầu giải quyết"}</button>
      </form>}
      {draftId ? <ProceedingDraftDetail key={draftId} path={recordPath} records={response} busy={pending} recordId={draftId} v2={v2}
        onClose={() => onDraftSelected(undefined)} onSaved={draftSaved} /> :
        response.meta.draftBlock === null && (response.meta.createDraftBlock ?
          <p className="text-sm text-muted">{response.meta.createDraftBlock}</p> :
          <ProceedingDraftEditor path={recordPath} records={response} busy={pending} onSaved={draftSaved} v2={v2} v2CaseNumber={v2CaseNumber} />)}
      {response.meta.startBlock && response.meta.draftBlock && (!v2 || response.data.length === 0) &&
        <p className="text-sm text-muted">{displayCopy(response.meta.startBlock)}</p>}
      {!v2 && <section className="space-y-3 border-t border-outline pt-4" aria-labelledby="closure-heading">
        <h3 id="closure-heading" className="font-semibold">Kết thúc không xử phạt</h3>
        {closure?.proposalBlock === null ? <form className="space-y-3" aria-busy={pending} onSubmit={(event) => {
          event.preventDefault();
          void write(recordPath, { kind: "NO_PENALTY_PROPOSAL", basisCode: noPenaltyBasis, evidenceId, reason: proposalReason },
            "Đã lưu đề xuất kết thúc không xử phạt.", () => { setEvidenceId(""); setProposalReason(""); setPageNumber(1); });
        }}>
          <p className="text-sm">Căn cứ · {noPenaltyBasisLabel}</p>
          <Choice title="Chứng cứ đối chiếu" value={evidenceId} onChange={setEvidenceId}
            options={Object.fromEntries(closure.evidence.map((image) => [
              image.id, "Phiên bản " + image.revision + " · " + caseDateLabel(image.capturedAt),
            ]))} />
          <label className={label}>Lý do đề xuất
            <textarea className={field} required maxLength={500} rows={3} value={proposalReason}
              onChange={(event) => setProposalReason(event.target.value)} />
          </label>
          <button className={button} disabled={pending}>{pending ? "Đang lưu…" : "Lưu đề xuất"}</button>
        </form> : !closure?.closed && <p className="text-sm text-muted">{closure?.proposalBlock && displayCopy(closure.proposalBlock)}</p>}
        {closure?.proposal && <div className="rounded-md border border-outline p-3 text-sm">
          <p className="font-semibold">{closure.closed ? "Đề xuất đã duyệt" : "Đề xuất mới nhất"}</p>
          <p>{noPenaltyBasisLabel} · {evidenceReference(closure.proposal.evidenceId, closure.proposal.evidenceRevision)}</p>
          <p className="wrap-anywhere">{closure.proposal.reason}</p>
        </div>}
        {closure?.closeBlock ? <p className="text-sm text-muted">{displayCopy(closure.closeBlock)}</p> :
          closure?.proposal && <button type="button" className={button} disabled={pending} onClick={() => {
            setReviewing(closure.proposal!.id);
            setMessage("");
            dialog.current?.showModal();
          }}>Duyệt kết thúc không xử phạt</button>}
      </section>}
      <div>
        <h3 className="font-semibold">Lịch sử giải quyết</h3>
        {!response.data.length && <p className="mt-2 text-sm text-muted">{pageNumber === 1 ?
          "Chưa ghi nhận liên hệ hoặc nháp thủ tục." : "Không có bản ghi trên trang này."}</p>}
        <ol className="mt-2 divide-y divide-outline text-sm">
          {response.data.map((row) => <li key={row.id} className="space-y-1 py-2">
            {row.kind === "NO_PENALTY_PROPOSAL" ? <>
              <p className="font-semibold">Đề xuất kết thúc không xử phạt{row.id !== closure?.proposal?.id && " · Đã được thay thế"}</p>
              <p>{noPenaltyBasisLabel} · {row.evidence && evidenceReference(row.evidence.id, row.evidence.revision)}</p>
              <p className="wrap-anywhere">{row.proposalReason}</p>
            </> : row.draftRevisions[0] ? <>
              <button type="button" className={link + " wrap-anywhere font-semibold"} onClick={() => onDraftSelected(row.id)}>
                {row.draftRevisions[0].confirmed ? "Mở biên bản" : "Mở nháp"} {row.referenceMock}
              </button>
              <p>{row.draftRevisions[0].confirmed ? (v2 ? "Đã xác nhận" : "Đã xác nhận mô phỏng") : "Bản nháp"}{!v2 && ` · Phiên bản ${row.draftRevisions[0].revision}`}</p>
            </> : <>
              <p className="wrap-anywhere font-semibold">{row.kind === "CONTACT" ? "Liên hệ" : "Nháp thủ tục"} · {row.referenceMock}</p>
              <p>{row.contactChannel && row.contactOutcome && [channels[row.contactChannel], outcomes[row.contactOutcome]].join(" · ")}
                {row.procedureCode && procedures[row.procedureCode]}</p>
            </>}
            <p className="text-muted">{row.recordedBy.displayNameMock} · {caseDateLabel(row.recordedAt)}</p>
          </li>)}
        </ol>
        {(pageNumber > 1 || response.page.hasMore) && <nav aria-label="Trang lịch sử giải quyết" className="mt-2 flex flex-wrap gap-4 text-sm">
          {pageNumber > 1 && <button className={link} onClick={() => setPageNumber(pageNumber - 1)}>Trang trước</button>}
          {response.page.hasMore && <button className={link} onClick={() => setPageNumber(pageNumber + 1)}>Trang sau</button>}
        </nav>}
      </div>
    </>}
    {decisionDraftAvailable && <DecisionDraftPanel casePath={casePath} onChanged={reload} onCaseChanged={onCaseChanged} v2={v2} />}
    {complianceAvailable && <CompliancePanel casePath={casePath} onCaseChanged={onCaseChanged} v2={v2} />}
    <dialog ref={dialog} aria-labelledby="closure-review-heading" onClose={() => { setReviewing(undefined); setMessage(""); }}
      onCancel={(event) => { if (pending) event.preventDefault(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border border-outline bg-surface p-5 text-ink backdrop:bg-black/45">
      <h3 id="closure-review-heading" className="text-lg font-semibold">Duyệt kết thúc không xử phạt</h3>
      <p className="mt-2 text-sm">Sau khi đóng, hồ sơ chỉ có thể xem và các phân công sẽ kết thúc.</p>
      {demoPublications && <p className="mt-2 text-sm">Bản phát hành nội bộ hiện tại sẽ được thu hồi khi đóng hồ sơ.</p>}
      {closure?.proposal?.id === reviewing && <p className="mt-2 wrap-anywhere text-sm">{closure?.proposal?.reason}</p>}
      <form className="mt-3 space-y-3" aria-busy={pending} onSubmit={(event) => {
        event.preventDefault();
        if (!closure || reviewBlock || !reviewing) return;
        void write(casePath + "/transitions", { action: "CLOSE_NO_PENALTY", proposalId: reviewing, reason: approvalReason },
          "Đã kết thúc hồ sơ không xử phạt.", () => { dialog.current?.close(); setApprovalReason(""); });
      }}>
        <label className={label}>Lý do duyệt
          <textarea className={field} required maxLength={500} rows={3} value={approvalReason} autoFocus
            onChange={(event) => setApprovalReason(event.target.value)} />
        </label>
        {(message || (response && reviewBlock)) && <p className="text-sm text-danger" role="alert">{message || (reviewBlock && displayCopy(reviewBlock))}</p>}
        <div className="flex flex-wrap items-center gap-4">
          <button className={button} disabled={pending || !response || !!reviewBlock}>{pending ? "Đang lưu…" : "Xác nhận đóng hồ sơ"}</button>
          <button type="button" className={link} disabled={pending} onClick={() => { setMessage(""); reload(); }}>Tải lại điều kiện</button>
          <button type="button" className={link} disabled={pending} onClick={() => dialog.current?.close()}>Hủy</button>
        </div>
      </form>
    </dialog>
  </section>;
}
