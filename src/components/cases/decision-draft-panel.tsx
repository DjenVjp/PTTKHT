"use client";

import { useRef, useState } from "react";
import type { SanctionDecisionStatus } from "../../../.local/prisma-client/enums";
import { displayCopy } from "../ui-copy";
import { button, errorMessage, field, IntakeApiError, intakeApi, jsonRequest, link, useIntake } from "../intake/client";
import { caseDateLabel, type DecisionDraftDetail, type DecisionDraftList } from "./client";
import { DemoDecisionActions } from "./demo-decision-actions";

const statuses = {
  DRAFT: "Nháp quyết định nội bộ", PENDING_APPROVAL: "Chờ xem nội bộ", WITHDRAWN: "Đã rút nháp",
  ISSUED: "Đã ban hành mô phỏng",
} satisfies Record<SanctionDecisionStatus, string>;
const label = "block space-y-1 text-sm font-semibold";
type Source = DecisionDraftList["meta"]["sources"][number];
type Editor = {
  id?: string; version?: number; caseVersion: number; content: string; notes: string;
  source?: Source; evidenceIds: string[];
};

function Snapshot({ data }: { data: DecisionDraftDetail["data"]["current"] }) {
  return <div className="space-y-1 text-sm">
    <p>Phiên bản {data.revision} · {data.savedBy.displayNameMock} · {caseDateLabel(data.savedAt)}</p>
    <p className="whitespace-pre-wrap break-words">{data.content}</p>
    {data.notes && <p className="whitespace-pre-wrap break-words">Ghi chú · {data.notes}</p>}
    {data.proceeding && <p className="break-words">
      Biên bản tham chiếu {data.proceeding.record.referenceMock} · Phiên bản {data.proceedingRevision}
    </p>}
    {data.evidence.length > 0 && <ul aria-label="Chứng cứ của phiên bản">
      {data.evidence.map(({ evidence }) => <li key={evidence.id}>
        <a className={link} href={"/api/v1/evidence/" + evidence.id + "/download"}>Chứng cứ phiên bản {evidence.revision}</a>
      </li>)}
    </ul>}
  </div>;
}

export function DecisionDraftPanel({ casePath, onChanged, onCaseChanged, v2 = false }: {
  v2?: boolean;
  casePath: string; onChanged: () => void; onCaseChanged: (message: string) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const [page, setPage] = useState(1);
  const [sourcesPage, setSourcesPage] = useState(1);
  const [before, setBefore] = useState<number>();
  const [queryVersion, setQueryVersion] = useState(0);
  const [editor, setEditor] = useState<Editor>();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const [conflict, setConflict] = useState(false);
  const requestInFlight = useRef(false);
  const retry = useRef<{ fingerprint: string; key: string }>(null);
  const withdrawal = useRef<HTMLDialogElement>(null);
  const withdrawVersion = useRef<{ caseVersion: number; version: number }>(null);

  const listPath = casePath + "/decisions";
  const list = useIntake<DecisionDraftList>(listPath + "?" + new URLSearchParams({ page: String(page), sourcesPage: String(sourcesPage) }), queryVersion);
  const view = list?.data;
  const visibleId = selected ?? (view?.meta.demoQa && !editor ?
    view.data.find((draft) => draft.status === "PENDING_APPROVAL" || draft.status === "ISSUED")?.id : undefined);
  const detailPath = visibleId ? "/decisions/" + visibleId : "";
  const reload = () => setQueryVersion((value) => value + 1);

  function choose(id?: string) {
    setSelected(id);
    setBefore(undefined);
    setEditor(undefined);
    setFailure("");
    setConflict(false);
  }

  async function write(path: string, method: string, payload: object, success: string) {
    if (requestInFlight.current) return false;
    requestInFlight.current = true;
    setPending(true);
    setFailure("");
    setMessage("");
    const request = jsonRequest(method, payload);
    const fingerprint = JSON.stringify([path, request.body]);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
    request.headers = { ...request.headers, "Idempotency-Key": retry.current.key };
    try {
      const { data } = await intakeApi<{ data: { decisionId: string } }>(path, request);
      retry.current = null;
      withdrawal.current?.close();
      setReason("");
      choose(data.decisionId);
      setPage(1);
      setMessage(success);
      reload();
      onChanged();
      if (path.endsWith("/issue") || path.endsWith("/delivery")) onCaseChanged(success);
      return true;
    } catch (error) {
      setFailure(errorMessage(error));
      if (error instanceof IntakeApiError && error.status === 409) {
        setConflict(true);
        reload();
        onChanged();
      }
      return false;
    } finally {
      requestInFlight.current = false;
      setPending(false);
    }
  }

  function save() {
    if (!editor || conflict || !view?.meta.canWrite) return;
    const { id, version, caseVersion, content, notes, source, evidenceIds } = editor;
    void write(id ? detailPath : listPath, id ? "PATCH" : "POST", {
      expectedCaseVersion: caseVersion, expectedVersion: version, content, notes, evidenceIds,
      ...(source && { proceedingRef: { recordId: source.id, revision: source.revision } }),
    }, "Đã lưu phiên bản nháp quyết định.");
  }

  return <section className="space-y-3 border-t border-outline pt-4" aria-labelledby="decision-draft-heading">
    <h3 id="decision-draft-heading" className="font-semibold">{view?.meta.demoQa ? (v2 ? "Quyết định xử phạt" : "Quyết định mô phỏng") : "Nháp quyết định nội bộ"}</h3>
    {!list && <p role="status" className="text-sm text-muted">Đang tải nháp quyết định…</p>}
    {list?.error && <div role="alert" className="space-y-2 text-sm">
      <p className="text-danger">{list.error}</p>
      <button type="button" className={link} onClick={reload}>Tải lại danh sách nháp</button>
    </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}
    {view && <>
      {!view.data.length && (
        v2 && !view.meta.basisEligible && page === 1
          ? <p data-testid="decision-outside-basis" className="rounded-md border border-outline bg-canvas px-3 py-2 text-sm text-muted">
              {displayCopy(view.meta.createBlock ?? "Hành vi này chưa có biểu khung xử phạt tự động, chưa mở tạo quyết định trực tuyến.")}
            </p>
          : <p className="text-sm text-muted">{page === 1
            ? (v2 ? "Chưa có quyết định xử phạt." : "Chưa có nháp quyết định để xem.")
            : "Không còn nháp trên trang này."}</p>
      )}
      <ul className="divide-y divide-outline">
        {view.data.map((draft) => <li key={draft.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <span>{v2 && draft.status === "ISSUED" ? "Đã ban hành" : statuses[draft.status]}{!v2 && ` · Phiên bản ${draft.currentRevision}`} · {caseDateLabel(draft.createdAt)}</span>
          <button type="button" className={link} aria-pressed={visibleId === draft.id} disabled={pending}
            onClick={() => choose(draft.id)}>{draft.status === "ISSUED" ? (v2 ? "Xem quyết định" : "Xem quyết định mô phỏng") : "Xem nháp quyết định"}</button>
        </li>)}
      </ul>
      {(page > 1 || view.page.hasMore) && <nav className="flex gap-4 text-sm" aria-label="Trang nháp quyết định">
        {page > 1 && <button type="button" className={link} onClick={() => setPage(page - 1)}>Trang trước</button>}
        {view.page.hasMore && <button type="button" className={link} onClick={() => setPage(page + 1)}>Trang sau</button>}
      </nav>}
      {view.meta.canProcess && view.meta.createBlock && (!v2 || (view.data.length === 0 && view.meta.basisEligible)) &&
        <p className="text-sm text-muted">{displayCopy(view.meta.createBlock)}</p>}
      {view.meta.canProcess && !view.meta.createBlock && !editor && <button type="button" className={button} onClick={() => {
        choose();
        setEditor({ caseVersion: view.meta.caseVersion,
          content: v2 ? "Quyết định xử phạt căn cứ trên hồ sơ và biên bản đã xác nhận." : "",
          source: v2 && view.meta.sources.length === 1 ? view.meta.sources[0] : undefined,
          notes: "", evidenceIds: [] });
      }}>Tạo nháp quyết định</button>}
    </>}
    {visibleId && <DecisionDetail key={visibleId} path={detailPath} queryVersion={queryVersion} before={before} setBefore={setBefore}
      view={view} v2={v2} pending={pending} blocked={conflict || Boolean(editor)}
      onEdit={(draft) => {
        if (!view) return;
        const current = draft.current;
        setFailure("");
        setConflict(false);
        setEditor({
          id: draft.id, version: draft.version, caseVersion: view.meta.caseVersion,
          content: current.content, notes: current.notes ?? "", evidenceIds: current.evidence.map(({ evidence }) => evidence.id),
          ...(current.proceeding && current.proceedingRevision !== null && {
            source: { ...current.proceeding.record, revision: current.proceedingRevision },
          }),
        });
      }}
      onSubmit={(draft) => view && void write(detailPath + "/submit", "POST", {
        expectedCaseVersion: view.meta.caseVersion, expectedVersion: draft.version,
      }, "Đã trình nháp quyết định để xem nội bộ.")}
      onWithdraw={(draft) => {
        if (!view) return;
        setFailure("");
        setConflict(false);
        setReason("");
        withdrawal.current?.showModal();
        withdrawVersion.current = { caseVersion: view.meta.caseVersion, version: draft.version };
      }}
      onCompare={(draft) => {
        if (!view) return;
        setEditor((value) => value && { ...value, version: draft.version, caseVersion: view.meta.caseVersion });
        withdrawVersion.current = { caseVersion: view.meta.caseVersion, version: draft.version };
        setConflict(false);
        setFailure("");
      }}
      conflict={conflict} reload={reload} dialog={withdrawal} reason={reason} setReason={setReason} failure={failure}
      onDemoCommand={(command, payload, success) => write(detailPath + "/" + command, "POST", payload, success)}
      onConfirmWithdraw={() => {
        const versions = withdrawVersion.current;
        if (!conflict && versions) void write(detailPath + "/withdraw", "POST", {
          expectedCaseVersion: versions.caseVersion, expectedVersion: versions.version, reason,
        }, "Đã rút nháp quyết định.");
      }} />}
    {editor && <>
      {conflict && !editor.id && view?.meta.canWrite && !view.meta.createBlock && <button type="button" className={link} onClick={() => {
        setEditor({ ...editor, caseVersion: view.meta.caseVersion });
        setConflict(false);
        setFailure("");
      }}>Dùng phiên bản hồ sơ mới</button>}
      <DecisionEditor editor={editor} setEditor={setEditor} view={view} sourcesPage={sourcesPage} setSourcesPage={setSourcesPage}
        pending={pending} blocked={conflict || !view?.meta.canWrite || (!editor.id && !!view.meta.createBlock)}
        onSave={save} onCancel={() => { setEditor(undefined); setConflict(false); setFailure(""); }} />
    </>}
  </section>;
}

function DecisionEditor({ editor, setEditor, view, sourcesPage, setSourcesPage, pending, blocked, onSave, onCancel }: {
  editor: Editor; setEditor: (editor: Editor) => void; view?: DecisionDraftList; sourcesPage: number;
  setSourcesPage: (page: number) => void; pending: boolean; blocked: boolean; onSave: () => void; onCancel: () => void;
}) {
  const options = view?.meta.sources ?? [];
  const sourceKey = (source: Source) => source.id + "/" + source.revision;
  const seen = editor.source && options.some((source) => sourceKey(source) === sourceKey(editor.source!));
  return <form className="space-y-3 rounded-md border border-outline p-3" aria-busy={pending} onSubmit={(event) => {
    event.preventDefault();
    onSave();
  }}>
    <label className={label}>Nội dung nháp quyết định
      <textarea className={field} rows={4} required maxLength={2000} value={editor.content}
        onChange={(event) => setEditor({ ...editor, content: event.target.value })} />
    </label>
    <label className={label}>Ghi chú nội bộ
      <textarea className={field} rows={2} maxLength={800} value={editor.notes}
        onChange={(event) => setEditor({ ...editor, notes: event.target.value })} />
    </label>
    <label className={label}>Nháp biên bản tham chiếu
      <select className={field} value={editor.source ? sourceKey(editor.source) : ""}
        onChange={(event) => setEditor({ ...editor, source: options.find((option) => sourceKey(option) === event.target.value) })}>
        <option value="">Chưa chọn nháp biên bản</option>
        {editor.source && !seen && <option value={sourceKey(editor.source)}>
          {editor.source.referenceMock} · Phiên bản {editor.source.revision} (đã chọn)
        </option>}
        {options.map((source) => <option key={sourceKey(source)} value={sourceKey(source)}>
          {source.referenceMock} · Phiên bản {source.revision}
        </option>)}
      </select>
    </label>
    <p className="text-sm text-muted">Cần phiên bản biên bản mới nhất để trình nội bộ.</p>
    {(sourcesPage > 1 || view?.meta.sourcesPage.hasMore) && <nav className="flex flex-wrap gap-4 text-sm" aria-label="Trang nháp biên bản">
      {sourcesPage > 1 && <button type="button" className={link} onClick={() => setSourcesPage(sourcesPage - 1)}>Nháp biên bản mới hơn</button>}
      {view?.meta.sourcesPage.hasMore && <button type="button" className={link} onClick={() => setSourcesPage(sourcesPage + 1)}>Nháp biên bản cũ hơn</button>}
    </nav>}
    {!!view?.meta.evidence.length && <fieldset className="space-y-1 text-sm">
      <legend className="font-semibold">Chứng cứ tham chiếu (tối đa 8)</legend>
      {view.meta.evidence.map((image) => {
        const checked = editor.evidenceIds.includes(image.id);
        return <label key={image.id} className="flex items-center gap-2">
          <input type="checkbox" checked={checked} disabled={!checked && editor.evidenceIds.length >= 8}
            onChange={() => setEditor({ ...editor, evidenceIds: checked ?
              editor.evidenceIds.filter((id) => id !== image.id) : [...editor.evidenceIds, image.id] })} />
          Phiên bản {image.revision} · {caseDateLabel(image.capturedAt)}
        </label>;
      })}
    </fieldset>}
    <div className="flex flex-wrap gap-4">
      <button className={button} disabled={pending || blocked}>{pending ? "Đang lưu…" : "Lưu nháp quyết định"}</button>
      <button type="button" className={link} disabled={pending} onClick={onCancel}>Hủy chỉnh sửa</button>
    </div>
  </form>;
}

function DecisionDetail({ path, queryVersion, before, setBefore, view, v2 = false, pending, blocked, conflict, reload, dialog, reason,
  setReason, failure, onEdit, onSubmit, onWithdraw, onCompare, onConfirmWithdraw, onDemoCommand }: {
  path: string; queryVersion: number; before?: number; setBefore: (before?: number) => void; view?: DecisionDraftList; v2?: boolean;
  pending: boolean; blocked: boolean; conflict: boolean; reload: () => void; dialog: React.RefObject<HTMLDialogElement | null>;
  reason: string; setReason: (reason: string) => void; failure: string;
  onEdit: (draft: DecisionDraftDetail["data"]) => void; onSubmit: (draft: DecisionDraftDetail["data"]) => void;
  onWithdraw: (draft: DecisionDraftDetail["data"]) => void; onCompare: (draft: DecisionDraftDetail["data"]) => void;
  onConfirmWithdraw: () => void;
  onDemoCommand: (command: "issue" | "delivery", payload: object, success: string) => Promise<boolean>;
}) {
  const response = useIntake<DecisionDraftDetail>(path + (before ? "?before=" + before : ""), queryVersion);
  const draft = response?.data?.data;
  const canWithdraw = view?.meta.canWrite && draft && (draft.status === "DRAFT" || draft.status === "PENDING_APPROVAL");
  return <div className="space-y-3 rounded-md border border-outline p-3" aria-label="Chi tiết nháp quyết định">
    {!response && <p role="status" className="text-sm text-muted">Đang tải chi tiết nháp…</p>}
    {response?.error && <div role="alert" className="space-y-2 text-sm">
      <p className="text-danger">{response.error}</p>
      <button type="button" className={link} onClick={reload}>Tải lại chi tiết</button>
    </div>}
    {draft && <>
      <h4 className="font-semibold">{v2 && draft.status === "ISSUED" ? "Đã ban hành" : statuses[draft.status]}</h4>
      {!draft.issued && <Snapshot data={draft.current} />}
      {draft.submittedAt && <p className="text-sm">
        Đã trình phiên bản {draft.submittedRevision} · {draft.submittedBy?.displayNameMock} · {caseDateLabel(draft.submittedAt)}
      </p>}
      {draft.withdrawnAt && <div className="text-sm">
        <p>Đã rút · {draft.withdrawnBy?.displayNameMock} · {caseDateLabel(draft.withdrawnAt)}</p>
        <p className="whitespace-pre-wrap break-words">Lý do rút · {draft.withdrawalReason}</p>
      </div>}
      {response.data && <DemoDecisionActions response={response.data} v2={v2} pending={pending} failure={failure}
        onCommand={onDemoCommand} reload={reload} />}
      {!(v2 && draft.status === "ISSUED" && !draft.history.length && !before) && <>
        <h5 className="text-sm font-semibold">Lịch sử nháp quyết định</h5>
        {!draft.history.length && <p className="text-sm text-muted">Chưa có phiên bản cũ trên trang này.</p>}
        {draft.history.map((item) => <details key={item.revision} className="space-y-2 border-t border-outline pt-2">
          <summary className="cursor-pointer text-sm">Phiên bản {item.revision} · {caseDateLabel(item.savedAt)}</summary>
          <Snapshot data={item} />
        </details>)}
      </>}
      {(before || response.data!.meta.nextBefore) && <nav className="flex flex-wrap gap-4 text-sm" aria-label="Trang lịch sử quyết định">
        {before && <button type="button" className={link} onClick={() => setBefore()}>Về phiên bản gần nhất</button>}
        {response.data!.meta.nextBefore !== null && <button type="button" className={link}
          onClick={() => setBefore(response.data!.meta.nextBefore ?? undefined)}>Phiên bản cũ hơn</button>}
      </nav>}
      {conflict && view && <button type="button" className={link} onClick={() => onCompare(draft)}>Đã đối chiếu bản mới</button>}
      {canWithdraw && !blocked && <div className="flex flex-wrap items-center gap-4">
        {draft.status === "DRAFT" && <>
          <button type="button" className={link} disabled={pending} onClick={() => onEdit(draft)}>Sửa nháp quyết định</button>
          {draft.current.proceeding ? <button type="button" className={button} disabled={pending} onClick={() => onSubmit(draft)}>
            Trình xem nội bộ
          </button> : <p className="text-sm text-muted">Chọn nháp biên bản tham chiếu trước khi trình.</p>}
        </>}
        <button type="button" className={link} disabled={pending} onClick={() => onWithdraw(draft)}>Rút nháp</button>
      </div>}
    </>}
    <dialog ref={dialog} aria-labelledby="withdraw-decision-title"
      onCancel={(event) => { if (pending) event.preventDefault(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border border-outline bg-surface p-5 text-ink backdrop:bg-black/45">
      <h4 id="withdraw-decision-title" className="font-semibold">Xác nhận rút nháp quyết định</h4>
      <p className="my-2 text-sm">Nháp đã rút và các phiên bản trước vẫn được lưu trong lịch sử.</p>
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onConfirmWithdraw(); }}>
        <label className={label}>Lý do rút
          <textarea className={field} required maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}
        <div className="flex flex-wrap gap-4">
          {conflict && draft && view && <button type="button" className={link} onClick={() => onCompare(draft)}>Dùng phiên bản mới</button>}
          <button className={button} disabled={pending || conflict || !canWithdraw}>Xác nhận rút nháp</button>
          <button type="button" className={link} disabled={pending} onClick={() => dialog.current?.close()}>Hủy</button>
        </div>
      </form>
    </dialog>
  </div>;
}
