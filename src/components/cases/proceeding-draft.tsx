"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ProcedureDraftCode } from "../../../.local/prisma-client/enums";
import { ADMIN_REFERENCE_HTML_PATTERN } from "../../shared/admin-codes";
import { button, errorMessage, field, intakeApi, IntakeApiError, jsonRequest, link, useIntake } from "../intake/client";
import { caseDateLabel, type InternalDraft, type Proceedings } from "./client";
import { ConfirmedProceeding, ProceedingConfirmation } from "./proceeding-confirmation";

export const procedures = {
  REVIEW_CASE_MATERIALS: "Rà soát tài liệu hồ sơ",
  PREPARE_INTERNAL_NOTE: "Chuẩn bị ghi chú nội bộ",
} satisfies Record<ProcedureDraftCode, string>;

type DraftRevision = InternalDraft["data"]["current"];
type DraftProps = {
  path: string; records: Proceedings; busy: boolean; onSaved: (recordId: string, message: string) => void;
};
const label = "block space-y-1 text-sm font-semibold";

function DraftSnapshot({ revision, canReadEvidence }: { revision: DraftRevision; canReadEvidence: boolean }) {
  return <dl className="space-y-2 text-sm">
    <div><dt className="text-muted">Nội dung giải quyết</dt><dd className="whitespace-pre-wrap wrap-anywhere">{revision.content}</dd></div>
    {revision.workDetails && <div><dt className="text-muted">Thông tin làm việc</dt>
      <dd className="whitespace-pre-wrap wrap-anywhere">{revision.workDetails}</dd></div>}
    {revision.notes && <div><dt className="text-muted">Ghi chú</dt>
      <dd className="whitespace-pre-wrap wrap-anywhere">{revision.notes}</dd></div>}
    <div><dt className="text-muted">Căn cứ tham chiếu</dt>
      <dd className="wrap-anywhere">{revision.basisSource ?? "Chưa ghi căn cứ."}
        {revision.basisStatus === "UNVERIFIED" && <span className="block font-medium">Chưa xác minh</span>}
      </dd>
    </div>
    {revision.evidence.length > 0 && <div><dt className="text-muted">Chứng cứ liên kết</dt><dd>
      <ul className="space-y-1">
        {revision.evidence.map(({ evidence }) => {
          const name = "Ảnh " + evidence.revision + " · " + caseDateLabel(evidence.capturedAt);
          return <li key={evidence.id}>{canReadEvidence ?
            <a className={link} href={"/api/v1/evidence/" + evidence.id + "/download"}>{name}</a> : name}</li>;
        })}
      </ul>
    </dd></div>}
  </dl>;
}

export function ProceedingDraftEditor({ path, records, busy, onSaved, draft, onCancel, v2 = false, v2CaseNumber }: DraftProps & {
  v2?: boolean; v2CaseNumber?: string;
  draft?: InternalDraft; onCancel?: () => void;
}) {
  const fieldId = useId();
  const initial = draft?.data.current;
  const [version, setVersion] = useState(draft?.meta.caseVersion ?? records.meta.caseVersion);
  const [expectedRevision, setExpectedRevision] = useState(initial?.revision);
  const [availableEvidence, setAvailableEvidence] = useState(records.meta.noPenalty.evidence);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [newer, setNewer] = useState<InternalDraft>();
  const [blocked, setBlocked] = useState<string | null>(null);
  const retry = useRef<{ body: string; key: string }>(null);
  const saveRequest = useRef<AbortController | null>(null);
  const endpoint = draft ? path + "/" + draft.data.id : path;
  const unavailable = busy || pending || Boolean(blocked);

  useEffect(() => () => { saveRequest.current?.abort(); }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unavailable || conflict || saveRequest.current) return;
    const form = new FormData(event.currentTarget);
    const body = {
      expectedVersion: version,
      ...(draft ? { expectedRevision } : {
        kind: "INTERNAL_DRAFT", procedureCode: form.get("procedureCode"), referenceMock: form.get("referenceMock"),
      }),
      content: form.get("content"), workDetails: form.get("workDetails"),
      notes: form.get("notes"), basisSource: form.get("basisSource"), evidenceIds: form.getAll("evidenceIds"),
    };
    const request = jsonRequest(draft ? "PATCH" : "POST", body);
    const payload = JSON.stringify(body);
    if (retry.current?.body !== payload) retry.current = { body: payload, key: crypto.randomUUID() };
    request.headers = { ...request.headers, "Idempotency-Key": retry.current.key };
    const controller = new AbortController();
    saveRequest.current = controller;
    request.signal = controller.signal;
    setPending(true);
    setError("");
    try {
      const result = await intakeApi<{ data: { recordId: string } }>(endpoint, request);
      if (!controller.signal.aborted) onSaved(result.data.recordId, "Đã lưu nháp biên bản.");
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(errorMessage(failure));
        setConflict(failure instanceof IntakeApiError && failure.status === 409);
      }
    } finally {
      saveRequest.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  async function refresh() {
    setPending(true);
    try {
      const list = await intakeApi<Proceedings>(path);
      setBlocked(list.meta.draftBlock);
      setAvailableEvidence(list.meta.noPenalty.evidence);
      setError("");
      setVersion(list.meta.caseVersion);
      if (draft && !list.meta.draftBlock) {
        const latest = await intakeApi<InternalDraft>(endpoint);
        setVersion(latest.meta.caseVersion);
        if (latest.data.revision !== expectedRevision) {
          setNewer(latest);
          return;
        }
      }
      setConflict(false);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return <form className="space-y-3" autoComplete="off" aria-busy={pending} onSubmit={(event) => void save(event)}>
    <h3 className="font-semibold">{draft ? "Chỉnh sửa nháp biên bản" : "Nháp biên bản nội bộ"}</h3>
    {!draft && <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <label className={label} htmlFor={fieldId + "-procedure"}>Nội dung thủ tục</label>
        <select id={fieldId + "-procedure"} className={field} name="procedureCode" required defaultValue={v2 ? "REVIEW_CASE_MATERIALS" : ""}>
          <option value="">Chọn một mục</option>
          {Object.entries(procedures).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
        </select>
      </div>
      <label className={label}>Mã bản nháp
        <input className={field} name="referenceMock" required maxLength={45}
          pattern={ADMIN_REFERENCE_HTML_PATTERN} placeholder={v2 ? "BB-HN-HS-01" : "DEMO-BB-01…"} spellCheck={false}
          defaultValue={v2CaseNumber ? "BB-HN-" + v2CaseNumber : undefined} />
      </label>
    </div>}
    <div className="space-y-1">
      <label className={label} htmlFor={fieldId + "-content"}>Nội dung giải quyết</label>
      <textarea id={fieldId + "-content"} className={field} name="content" required maxLength={2000} rows={4}
        defaultValue={initial?.content} />
    </div>
    <div className="space-y-1">
      <label className={label} htmlFor={fieldId + "-work"}>Thông tin làm việc</label>
      <textarea id={fieldId + "-work"} className={field} name="workDetails" maxLength={800} rows={2}
        defaultValue={initial?.workDetails ?? ""} />
    </div>
    <div className="space-y-1">
      <label className={label} htmlFor={fieldId + "-notes"}>Ghi chú</label>
      <textarea id={fieldId + "-notes"} className={field} name="notes" maxLength={800} rows={2}
        defaultValue={initial?.notes ?? ""} />
    </div>
    <div className="space-y-1">
      <label className={label} htmlFor={fieldId + "-basis"}>Nguồn căn cứ tham chiếu</label>
      <input id={fieldId + "-basis"} className={field} name="basisSource" maxLength={300} defaultValue={initial?.basisSource ?? ""}
        aria-describedby={fieldId + "-basis-hint"} />
      <span id={fieldId + "-basis-hint"} className="block text-sm text-muted">
        Căn cứ nhập tại đây được lưu ở trạng thái chưa xác minh.
      </span>
    </div>
    {availableEvidence.length > 0 && <fieldset className="space-y-2 text-sm">
      <legend className="font-semibold">Chứng cứ của hồ sơ</legend>
      <p className="text-muted">Có thể chọn tối đa 8 ảnh.</p>
      {availableEvidence.map((image) => <label key={image.id} className="flex items-center gap-2">
        <input type="checkbox" name="evidenceIds" value={image.id}
          defaultChecked={initial?.evidence.some(({ evidence }) => evidence.id === image.id) ?? (v2 && availableEvidence.length === 1)} />
        Ảnh {image.revision} · {caseDateLabel(image.capturedAt)}
      </label>)}
    </fieldset>}
    {(error || blocked) && <p role="alert" className="text-sm text-danger">{error || blocked}</p>}
    {newer && <div className="space-y-2 rounded-md border border-outline p-3">
      <p className="font-semibold">Phiên bản mới nhất · {newer.data.revision}</p>
      <DraftSnapshot revision={newer.data.current} canReadEvidence={newer.meta.canReadEvidence} />
      <button type="button" className={link} disabled={unavailable} onClick={() => {
        setExpectedRevision(newer.data.revision);
        setNewer(undefined);
        setConflict(false);
      }}>Giữ nội dung nhập và sửa trên bản mới</button>
    </div>}
    <div className="flex flex-wrap items-center gap-4">
      <button className={button} disabled={unavailable || conflict}>{pending ? "Đang lưu…" : "Lưu nháp biên bản"}</button>
      {conflict && !newer && <button type="button" className={link} disabled={pending} onClick={() => void refresh()}>Tải lại dữ liệu</button>}
      {onCancel && <button type="button" className={link} disabled={pending} onClick={onCancel}>Hủy chỉnh sửa</button>}
    </div>
  </form>;
}

export function ProceedingDraftDetail({ path, records, busy, onSaved, recordId, onClose, v2 = false }: DraftProps & {
  recordId: string; onClose: () => void; v2?: boolean;
}) {
  const [before, setBefore] = useState<number>();
  const [editing, setEditing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const query = useIntake<InternalDraft>(path + "/" + recordId + (before ? "?before=" + before : ""), refresh);
  const draft = query?.data;
  return <section className="space-y-3 rounded-md border border-outline p-4" aria-labelledby="internal-draft-heading">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 id="internal-draft-heading" className="font-semibold">
        {draft?.data.confirmation ? "Biên bản nội bộ" : "Nháp biên bản nội bộ"} {draft?.data.referenceMock}
      </h3>
      <button type="button" className={link} onClick={onClose}>{draft?.data.confirmation ? "Đóng biên bản" : "Đóng bản nháp"}</button>
    </div>
    {!query && <p role="status">Đang tải bản nháp…</p>}
    {query?.error && <div role="alert" className="space-y-2">
      <p className="text-danger">{query.error}</p>
      <button type="button" className={link} onClick={() => setRefresh((value) => value + 1)}>Tải lại bản nháp</button>
    </div>}
    {draft && <>
      {draft.data.confirmation ? <ConfirmedProceeding confirmation={draft.data.confirmation} v2={v2} /> :
        <p className="text-sm">Bản nháp · Phiên bản {draft.data.revision} · {draft.data.current.savedBy.displayNameMock} · {caseDateLabel(draft.data.current.savedAt)}</p>}
      {editing && !draft.data.confirmation && records.meta.draftBlock === null ?
        <ProceedingDraftEditor path={path} records={records} busy={busy} draft={draft} onSaved={onSaved} onCancel={() => setEditing(false)} v2={v2} /> :
        <DraftSnapshot revision={draft.data.current} canReadEvidence={draft.meta.canReadEvidence} />}
      {!editing && !draft.data.confirmation && records.meta.draftBlock === null && <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => setEditing(true)}>Chỉnh sửa nháp</button>
        <ProceedingConfirmation draft={draft} endpoint={path + "/" + recordId} busy={busy} v2={v2} onConfirmed={() => {
          setRefresh((value) => value + 1);
          onSaved(recordId, v2 ? "Đã xác nhận biên bản." : "Đã xác nhận biên bản mô phỏng.");
        }} />
      </div>}
      <h4 className="font-semibold">Lịch sử phiên bản</h4>
      {!draft.data.history.length && <p className="text-sm text-muted">Chưa có phiên bản trước.</p>}
      {draft.data.history.map((item) => <details className="space-y-2 border-t border-outline py-2" key={item.revision}>
        <summary className="cursor-pointer text-sm">Phiên bản {item.revision} · {item.savedBy.displayNameMock} · {caseDateLabel(item.savedAt)}</summary>
        <DraftSnapshot revision={item} canReadEvidence={draft.meta.canReadEvidence} />
      </details>)}
      {!editing && (before || draft.meta.nextBefore) && <nav className="flex flex-wrap gap-4 text-sm" aria-label="Trang lịch sử bản nháp">
        {before && <button type="button" className={link} onClick={() => setBefore(undefined)}>Trang mới nhất</button>}
        {draft.meta.nextBefore && <button type="button" className={link} onClick={() => setBefore(draft.meta.nextBefore ?? undefined)}>Phiên bản cũ hơn</button>}
      </nav>}
    </>}
  </section>;
}
