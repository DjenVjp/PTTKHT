"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { displayCopy } from "../ui-copy";
import { area, button, card, errorMessage, field, intakeApi, jsonRequest, link, states, useIntake, vehicles } from "../intake/client";
import { EvidencePreview } from "../intake/evidence-preview";
import { NoticePanel } from "../notifications/notice-panel";
import { ProceedingPanel } from "./proceeding-panel";
import { PublicationPanel } from "./publication-panel";
import { PublicationEditionsPanel } from "./publication-editions-panel";
import { caseDateLabel, casesPath, caseStates, type CaseDetail, type Person } from "./client";

const actions = {
  SUBMIT_REVIEW: "Gửi duyệt hồ sơ", APPROVE_CASE: "Duyệt hồ sơ", RETURN_FOR_VERIFICATION: "Trả để xác minh lại",
  ASSIGN_CASE: "Phân công", INTERNAL_TRANSFER: "Chuyển nội bộ", EXTERNAL_HANDOFF: "Bàn giao ra ngoài",
  RECOVER_PROCESSOR_ASSIGNMENT: "Khôi phục phân công xử lý",
};
const auditActions: Record<string, string> = {
  ...actions,
  CREATE_CASE: "Lập hồ sơ",
  LINK_V2_CITIZEN: "Liên kết người điều khiển",
  NOTICE_DISPATCH_SUCCESS: "Ghi nhận đã gửi thông báo",
  START_RESOLUTION: "Ghi nhận liên hệ và bắt đầu giải quyết",
  CREATE_PROCEDURE_DRAFT: "Lưu nháp thủ tục",
  CREATE_INTERNAL_PROCEDURE_DRAFT: "Lưu nháp biên bản",
  EDIT_INTERNAL_PROCEDURE_DRAFT: "Chỉnh sửa nháp biên bản",
  CONFIRM_INTERNAL_PROCEDURE_DRAFT: "Xác nhận biên bản",
  PROPOSE_NO_PENALTY: "Đề xuất kết thúc không xử phạt",
  CLOSE_NO_PENALTY: "Duyệt kết thúc không xử phạt",
  RECORD_DEMO_COMPLIANCE: "Ghi nhận nộp phạt",
  SUBMIT_V2_PAYMENT: "Ghi nhận giao dịch nộp phạt",
  REVIEW_DEMO_COMPLIANCE: "Xác nhận chứng từ nộp phạt",
  CLOSE_COMPLIED: "Đóng hồ sơ hoàn tất chấp hành",
  SEED_DEMO_CASE_READY: "Khởi tạo hồ sơ từ hệ thống giám sát",
};
type Action = keyof typeof actions;
const duties = { PROCESSOR: "Người xử lý", APPROVER: "Người duyệt" };
const secondaryButton = "inline-flex min-h-10 items-center rounded-md border border-action bg-white px-4 py-2 font-semibold text-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";
const tabLabels = { facts: "Hồ sơ", notice: "Thông báo", resolution: "Giải quyết", publication: "Phát hành" };
const caseTabs = ["facts", "notice", "resolution", "publication"] as const;
const simpleTabs = caseTabs.slice(0, 3);
const v2NextStep: Partial<Record<keyof typeof caseStates, string>> = {
  NEW: "Kiểm tra thông tin xác minh rồi chọn Gửi duyệt hồ sơ.",
  PENDING_APPROVAL: "Đối chiếu thông tin xác minh rồi chọn Duyệt hồ sơ hoặc Trả để xác minh lại.",
  RETURNED_FOR_VERIFICATION: "Mở bản ghi nguồn và xác minh lại trước khi gửi duyệt.",
  NOTIFICATION_PENDING: "Soạn, phát hành và ghi nhận kết quả gửi thông báo tại mục Thông báo.",
  AWAITING_CONTACT: "Ghi nhận liên hệ của người vi phạm tại mục Giải quyết.",
  UNDER_RESOLUTION: "Xác nhận biên bản, lập nháp và xem điều kiện ban hành quyết định.",
  AWAITING_COMPLIANCE: "Ghi nhận giao quyết định, biên lai nộp phạt và đóng hồ sơ tại mục Giải quyết.",
  CLOSED_COMPLIED: "Hồ sơ đã hoàn tất chấp hành và đóng lưu trữ.",
};
const effects: Record<Action, string> = {
  SUBMIT_REVIEW: "Hồ sơ sẽ chuyển sang chờ duyệt.",
  APPROVE_CASE: "Hồ sơ sẽ chuyển sang chờ thông báo.",
  RETURN_FOR_VERIFICATION: "Cần mở lại bản ghi và xác minh lại trước khi gửi duyệt.",
  ASSIGN_CASE: "Phân công mới sẽ thay thế người đang phụ trách nhiệm vụ này.",
  RECOVER_PROCESSOR_ASSIGNMENT: "Người xử lý mới sẽ thay người hiện tại. Trạng thái hồ sơ giữ nguyên.",
  INTERNAL_TRANSFER: "Đơn vị nhận sẽ tiếp quản hồ sơ. Trạng thái hồ sơ giữ nguyên.",
  EXTERNAL_HANDOFF: "Hồ sơ sẽ chuyển sang Đã chuyển xử lý và kết thúc các phân công hiện tại.",
};

function PersonSelect({ label, name, candidates, required = true }: {
  label: string; name: string; candidates: Person[]; required?: boolean;
}) {
  return <label className="block space-y-1 text-sm font-semibold">{label}
    <select name={name} className={field} required={required} defaultValue="">
      <option value="">{required ? "Chọn nhân sự" : "Chưa giao người duyệt"}</option>
      {candidates.map((candidate) => <option value={candidate.id} key={candidate.id}>{candidate.displayNameMock}</option>)}
    </select>
  </label>;
}

function CaseDialog({ action, row, pending, message, onClose, onSubmit, onReload }: {
  action: Action; row: CaseDetail; pending: boolean; message: string;
  onClose: () => void; onSubmit: (action: Action, form: FormData) => void;
  onReload: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [duty, setDuty] = useState<keyof typeof duties>("APPROVER");
  const [targetId, setTargetId] = useState("");
  const { approvers, processors, internalTargets, externalTargets } = row.commands;
  const target = internalTargets.find((unit) => unit.id === targetId);
  const isRecovery = action === "RECOVER_PROCESSOR_ASSIGNMENT";
  const recovery = row.commands.recovery;
  const recoveryBlock = recovery ? recovery.block : "Bạn không còn đủ điều kiện khôi phục phân công.";
  useEffect(() => { dialog.current?.showModal(); }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit(action, new FormData(event.currentTarget));
  }
  const needReason = action !== "SUBMIT_REVIEW" && action !== "APPROVE_CASE";
  return <dialog ref={dialog} aria-labelledby="case-action-title" onClose={onClose}
    onCancel={(event) => { if (pending) event.preventDefault(); }}
    className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-lg border border-outline bg-surface p-5 text-ink backdrop:bg-black/45 sm:p-6">
    <h2 id="case-action-title" className="text-lg font-semibold">{actions[action]}</h2>
    <p className="mt-2 text-sm text-muted">{effects[action]}</p>
    <form onSubmit={submit} className="mt-4 space-y-4" aria-busy={pending}>
      {action === "ASSIGN_CASE" && <>
        <label className="block space-y-1 text-sm font-semibold">Nhiệm vụ
          <select name="duty" className={field} value={duty} onChange={(event) => setDuty(event.target.value as keyof typeof duties)}>
            {Object.entries(duties).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <PersonSelect key={duty} name="assignedToId" label="Nhân sự được giao"
          candidates={(duty === "APPROVER" ? approvers : processors).filter((person) =>
            !row.assignments.some((assignment) => assignment.duty === duty && !assignment.endedAt && assignment.assignedTo.id === person.id))} />
      </>}
      {isRecovery && (recoveryBlock ? <p className="text-sm text-muted" role="status">{displayCopy(recoveryBlock)}</p> :
        <PersonSelect name="assignedToId" label="Người xử lý thay thế" candidates={recovery?.processors ?? []} />)}
      {action === "INTERNAL_TRANSFER" && <>
        <label className="block space-y-1 text-sm font-semibold">Đơn vị nhận
          <select name="toUnitId" className={field} value={targetId} required onChange={(event) => setTargetId(event.target.value)}>
            <option value="">Chọn đơn vị</option>
            {internalTargets.filter((unit) => unit.processors.length > 0).map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </select>
        </label>
        {target && <>
          <PersonSelect key={target.id + "processor"} name="processorId" label="Người xử lý bên nhận" candidates={target.processors} />
          <PersonSelect key={target.id + "approver"} name="approverId" label="Người duyệt bên nhận" candidates={target.approvers} required={false} />
        </>}
      </>}
      {action === "EXTERNAL_HANDOFF" && <label className="block space-y-1 text-sm font-semibold">Đầu mối nhận
        <select name="externalTargetLabelMock" className={field} defaultValue="" required>
          <option value="">Chọn đầu mối</option>
          {externalTargets.map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>}
      {needReason && <label className="block space-y-1 text-sm font-semibold">Lý do <span aria-hidden="true">*</span>
        <textarea className={field} name="reason" required maxLength={500} rows={3} />
      </label>}
      {message && <p role="alert" className="text-sm text-danger">{message}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button className={button} disabled={pending || (isRecovery && !!recoveryBlock)}>
          {pending ? (isRecovery ? "Đang xử lý…" : "Đang lưu…") : "Xác nhận"}
        </button>
        {isRecovery && message && <button type="button" className={link} disabled={pending} onClick={onReload}>Tải lại điều kiện</button>}
        <button type="button" className={link} disabled={pending} onClick={() => dialog.current?.close()}>Hủy</button>
      </div>
    </form>
  </dialog>;
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-muted">{label}</dt><dd className="wrap-anywhere">{children}</dd></div>;
}

export function CaseDetailView({ id, demoPublications = false, v2 = false }: {
  id: string; demoPublications?: boolean; v2?: boolean;
}) {
  const router = useRouter();
  const search = useSearchParams();
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [dialog, setDialog] = useState<Action>();
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [tab, setTab] = useState<(typeof caseTabs)[number]>("facts");
  const [draftId, setDraftId] = useState<string>();
  const approvalKey = useRef<{ version: number; key: string }>(null);
  const recoveryKey = useRef<{ body: string; key: string }>(null);
  const [recoveryRow, setRecoveryRow] = useState<CaseDetail>();
  const detail = useIntake<{ data: CaseDetail }>("/cases/" + id, refresh);
  const row = detail?.data?.data;
  const reload = () => setRefresh((value) => value + 1);
  const open = (action: Action) => {
    setRecoveryRow(undefined);
    setMessage("");
    if (v2 && (action === "SUBMIT_REVIEW" || action === "APPROVE_CASE")) {
      void act(action, new FormData());
      return;
    }
    setDialog(action);
  };
  const close = () => setDialog(undefined);
  const tabs = v2 ? simpleTabs : caseTabs;
  const queryTab = tabs.find((item) => item === search.get("tab"));
  const suggestedTab = row?.status === "NOTIFICATION_PENDING" ? "notice" :
    row?.status === "AWAITING_CONTACT" || row?.status === "UNDER_RESOLUTION" ||
      row?.status === "AWAITING_COMPLIANCE" || row?.status === "CLOSED_COMPLIED" ? "resolution" : "facts";
  const selectedTab = row?.noticeAvailable ? v2 ? queryTab ?? suggestedTab : tab : "facts";
  function selectTab(next: (typeof caseTabs)[number], afterCommand = false) {
    if (!v2) { setTab(next); return; }
    if (queryTab === next) return;
    const query = new URLSearchParams(search);
    query.set("tab", next);
    if (afterCommand) window.history.replaceState(null, "", "?" + query);
    else window.history.pushState(null, "", "?" + query);
  }
  const caseActions: [Action, string | null][] = !row ? [] : v2 ?
    (row.v2ReadOnly ? [] :
      row.status === "NEW" || row.status === "RETURNED_FOR_VERIFICATION" ? [["SUBMIT_REVIEW", row.commands.submit]] :
        row.status === "PENDING_APPROVAL" ? [["APPROVE_CASE", row.commands.approve], ["RETURN_FOR_VERIFICATION", row.commands.return]] : []) :
    [
                ["SUBMIT_REVIEW", row.commands.submit], ["APPROVE_CASE", row.commands.approve],
                ["RETURN_FOR_VERIFICATION", row.commands.return], ["ASSIGN_CASE", row.commands.assignmentBlock],
                ...(row.commands.recovery ? [["RECOVER_PROCESSOR_ASSIGNMENT", row.commands.recovery.block]] : []),
                ["INTERNAL_TRANSFER", row.commands.transferBlock ??
                  (row.commands.internalTargets.some((unit) => unit.processors.length > 0) ? null : "Chưa có người xử lý phù hợp ở đơn vị nhận.")],
                ["EXTERNAL_HANDOFF", row.commands.transferBlock ??
                  (row.commands.externalTargets.length ? null : "Chưa có đầu mối bàn giao trong phạm vi của bạn.")],
              ] as [Action, string | null][];

  async function reloadRecovery() {
    setPending(true);
    setMessage("");
    try {
      const result = await intakeApi<{ data: CaseDetail }>("/cases/" + id);
      setRecoveryRow(result.data);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setPending(false); }
  }

  async function act(action: Action, form: FormData) {
    const current = action === "RECOVER_PROCESSOR_ASSIGNMENT" ? recoveryRow ?? row : row;
    if (!current || pending) return;
    const payload = { ...Object.fromEntries([...form].filter(([, value]) => value !== "")), expectedVersion: current.version };
    const path = "/cases/" + id;
    let requestPath = path + "/transitions";
    let options = jsonRequest("POST", { ...payload, action });
    if (action === "ASSIGN_CASE") {
      requestPath = path + "/assignments";
      options = jsonRequest("POST", payload);
    } else if (action === "RECOVER_PROCESSOR_ASSIGNMENT") {
      requestPath = path + "/assignments";
      const body = JSON.stringify({ ...payload, action });
      if (recoveryKey.current?.body !== body) recoveryKey.current = { body, key: crypto.randomUUID() };
      options.headers = { ...options.headers, "Idempotency-Key": recoveryKey.current.key };
    } else if (action === "INTERNAL_TRANSFER" || action === "EXTERNAL_HANDOFF") {
      requestPath = path + "/transfers";
      options = jsonRequest("POST", { ...payload, type: action });
    } else if (action === "APPROVE_CASE") {
      if (approvalKey.current?.version !== current.version) approvalKey.current = { version: current.version, key: crypto.randomUUID() };
      options.headers = { ...options.headers, "Idempotency-Key": approvalKey.current.key };
    }
    setPending(true);
    setMessage("");
    setConfirmation("");
    try {
      await intakeApi(requestPath, options);
      close();
      if (action === "INTERNAL_TRANSFER") router.push(casesPath);
      else {
        setConfirmation(v2 && action === "APPROVE_CASE" ? "Đã duyệt hồ sơ. Tiếp tục ở mục Thông báo." :
          "Đã lưu thao tác " + actions[action].toLowerCase() + ".");
        if (v2 && action === "APPROVE_CASE") selectTab("notice", true);
        reload();
      }
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-6">
    <nav aria-label="Điều hướng nội bộ" className="mb-4 flex flex-wrap gap-4 text-sm">
      {!v2 && <Link href="/quan-ly" className={link}>Khu vực nội bộ</Link>}
      <Link href={casesPath} className={link}>Danh sách hồ sơ</Link>
    </nav>
    {confirmation && <p role="status" className="mb-4 rounded-md border border-outline bg-white px-4 py-2">{confirmation}</p>}
    {!detail && <p className={card} role="status">Đang tải chi tiết hồ sơ…</p>}
    {detail?.error && <div className={card} role="alert"><p className="text-danger">{detail.error}</p>
      <button className={link + " mt-2"} onClick={reload}>Tải lại hồ sơ</button>
    </div>}
    {message && !dialog && <div className={card + " mb-4"} role="alert"><p className="text-danger">{message}</p>
      <button className={link + " mt-2"} onClick={() => { setMessage(""); reload(); }}>Tải lại hồ sơ</button>
    </div>}
    {row && <>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="text-balance text-2xl font-semibold">Hồ sơ <span translate="no">{row.caseNumber}</span></h1>
          <p className="mt-1 text-sm text-muted">{row.orgUnit.name}</p></div>
        <span className="rounded-md border border-outline bg-white px-3 py-1 font-semibold" data-testid="case-state">{caseStates[row.status]}</span>
      </header>
      {v2 && row.v2ReadOnly && <p role="status" data-testid="case-readonly-notice" className="mb-4 rounded-md border border-outline bg-surface px-4 py-3 text-sm text-muted">
        Hồ sơ thuộc cán bộ {row.readOnlyOwnerName ?? "khác trong đơn vị"} phụ trách. Bạn đang xem ở chế độ chỉ đọc.
      </p>}
      {v2 && !row.v2ReadOnly && v2NextStep[row.status] && <p className="mb-4 rounded-md border border-outline bg-surface px-4 py-3 text-sm">
        {row.status === "AWAITING_COMPLIANCE" && row.decisionDelivered
          ? "Ghi nhận biên lai nộp phạt, xác nhận chấp hành và đóng hồ sơ tại mục Giải quyết."
          : v2NextStep[row.status]}
      </p>}
      {row.noticeAvailable && <div role="tablist" aria-label="Nội dung hồ sơ"
        className="mb-4 flex gap-1 overflow-x-auto border-b border-outline"
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const index = tabs.indexOf(selectedTab);
          const offset = event.key === "ArrowLeft" ? -1 : 1;
          const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] :
            tabs[(index + offset + tabs.length) % tabs.length];
          selectTab(next);
          event.currentTarget.querySelector<HTMLButtonElement>("#case-tab-" + next)?.focus();
        }}>
        {tabs.map((item) => <button type="button" key={item}
          role="tab" id={"case-tab-" + item} aria-controls={"case-panel-" + item} aria-selected={selectedTab === item}
          tabIndex={selectedTab === item ? 0 : -1} onClick={() => selectTab(item)}
          className={"shrink-0 min-h-11 touch-manipulation border-b-2 px-3 py-2 text-sm font-semibold hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action sm:px-4 " +
            (selectedTab === item ? "border-action text-action" : "border-transparent text-muted")}>
          {tabLabels[item]}
        </button>)}
      </div>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(19rem,1fr)]">
        <div id="case-panel-facts" role={row.noticeAvailable ? "tabpanel" : undefined}
          aria-labelledby={row.noticeAvailable ? "case-tab-facts" : undefined} tabIndex={row.noticeAvailable ? 0 : undefined}
          className={selectedTab === "facts" ? "grid min-w-0 gap-4" : "hidden"}>
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Thông tin xác minh</h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <Item label="Biển số ghi nhận">{row.plateObserved}</Item>
              <Item label="Loại phương tiện">{vehicles[row.vehicleTypeObserved]}</Item>
              <Item label="Thời điểm xảy ra">{caseDateLabel(row.occurredAt)}</Item>
              <Item label="Địa điểm">{row.locationText}</Item>
              <Item label="Hành vi nghi vấn">{row.violationName}</Item>
              <Item label="Đơn vị ghi nhận">{row.originUnitName}</Item>
              <Item label={v2 ? "Trạng thái bản ghi nguồn" : "Trạng thái sự kiện"}>{states[row.eventStatus]}</Item>
              <Item label={v2 ? "Lần xác minh áp dụng" : "Lần xác minh trong hồ sơ"}>{row.verificationRevision}</Item>
            </dl>
            {row.eventLinkId && <Link className={link + " mt-4 inline-block"} href={area + "/" + row.eventLinkId}>Mở bản ghi và chứng cứ</Link>}
            {row.status === "RETURNED_FOR_VERIFICATION" && <p className="mt-3 text-sm text-muted">
              Đơn vị ghi nhận cần mở lại bản ghi và có kết luận xác minh mới trước khi gửi duyệt.
            </p>}
          </section>
          {row.evidence.length > 0 && <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Ảnh chứng cứ</h2>
            <ul className="space-y-4">
              {row.evidence.map((item) => <li key={item.id} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold">Ảnh {item.revision} · {item.mime === "image/png" ? "PNG" : "JPEG"}</span>
                  <span className="text-muted tabular-nums">{caseDateLabel(item.capturedAt)} · {Math.ceil(item.sizeBytes / 1024)} KiB</span>
                </div>
                <EvidencePreview
                  id={item.id}
                  revision={item.revision}
                  alt={`Ảnh chứng cứ ${item.revision} của hồ sơ ${row.caseNumber}`}
                  title={`Hồ sơ ${row.caseNumber} · Ảnh ${item.revision} · ${row.plateObserved}`}
                  subtitle={`${row.violationName} · ${caseDateLabel(item.capturedAt)}`}
                  openInLightboxOnLink={v2}
                />
              </li>)}
            </ul>
          </section>}
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Lịch sử xác minh</h2>
            <ol className="space-y-3 text-sm">
              {row.verification.map((entry) => <li key={entry.revision} className="border-l-2 border-accent pl-3">
                <p className="font-semibold">Lần {entry.revision} · {states[entry.result]}</p>
                <p className="text-muted">{entry.reviewer.displayNameMock} · {caseDateLabel(entry.createdAt)}</p>
                <p className="wrap-anywhere">{entry.reason}</p>
              </li>)}
            </ol>
          </section>
          {!v2 && <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Lịch sử phân công</h2>
            <ul className="divide-y divide-outline text-sm">
              {row.assignments.map((item) => <li className="space-y-1 py-2" key={item.id}>
                <p className="font-semibold">{duties[item.duty]} · {item.assignedTo.displayNameMock}</p>
                <p className="text-muted">{item.assignedBy.displayNameMock} · {caseDateLabel(item.assignedAt)} · {item.endedAt ? "Kết thúc " + caseDateLabel(item.endedAt) : "Đang phụ trách"}</p>
                <p className="wrap-anywhere">{item.reason}</p>
              </li>)}
            </ul>
          </section>}
          {!v2 && <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Lịch sử chuyển hồ sơ</h2>
            {!row.transfers.length && <p className="text-sm text-muted">Chưa chuyển hồ sơ.</p>}
            <ul className="divide-y divide-outline text-sm">
              {row.transfers.map((item) => <li className="space-y-1 py-2" key={item.id}>
                <p className="font-semibold">{actions[item.type]} · {item.fromUnit.name} → {item.toUnit?.name ?? item.externalTargetLabelMock}</p>
                <p className="text-muted">{item.approvedBy.displayNameMock} · {caseDateLabel(item.occurredAt)}</p>
                <p className="wrap-anywhere">{item.reason}</p>
              </li>)}
            </ul>
          </section>}
        </div>
        {row.noticeAvailable && <div id="case-panel-notice" role="tabpanel" aria-labelledby="case-tab-notice" tabIndex={0}
          className={selectedTab === "notice" ? "min-w-0" : "hidden"}>
          {selectedTab === "notice" && <NoticePanel caseId={id} v2CaseNumber={v2 ? row.caseNumber : undefined}
            onCaseChanged={(saved, sent) => {
              if (v2 && sent) selectTab("resolution", true);
              setConfirmation(v2 && sent ? "Đã ghi nhận gửi thông báo thành công. Tiếp tục tại mục Giải quyết." : saved);
              reload();
            }} />}
        </div>}
        {row.noticeAvailable && <div id="case-panel-resolution" role="tabpanel" aria-labelledby="case-tab-resolution" tabIndex={0}
          className={selectedTab === "resolution" ? "min-w-0" : "hidden"}>
          {selectedTab === "resolution" && <ProceedingPanel caseId={id} demoPublications={demoPublications}
            v2={v2} v2CaseNumber={v2 ? row.caseNumber : undefined}
            decisionDraftAvailable={row.decisionDraftAvailable &&
              (!v2 || row.status === "UNDER_RESOLUTION" || row.status === "AWAITING_COMPLIANCE" || row.status === "CLOSED_COMPLIED")} complianceAvailable={row.complianceAvailable}
            draftId={draftId} onDraftSelected={setDraftId}
            onCaseChanged={(saved) => { setConfirmation(saved); reload(); }} />}
        </div>}
        {!v2 && row.noticeAvailable && <div id="case-panel-publication" role="tabpanel" aria-labelledby="case-tab-publication" tabIndex={0}
          className={selectedTab === "publication" ? "min-w-0" : "hidden"}>
          {selectedTab === "publication" && <>
            {demoPublications && <PublicationEditionsPanel caseId={id} />}
            <PublicationPanel caseId={id} />
          </>}
        </div>}
        <aside className="grid min-w-0 gap-4">
          {caseActions.length > 0 && <section className={card} aria-labelledby="case-workflow">
            <h2 id="case-workflow" className="mb-3 text-lg font-semibold">Thao tác hồ sơ</h2>
            <ul className="space-y-3">
              {caseActions.map(([action, block]) => <li key={action}>
                {block ? <div className="text-sm"><p className="font-semibold">{actions[action]}</p><p className="text-muted">{displayCopy(block)}</p></div> :
                  <button className={action === "APPROVE_CASE" || action === "SUBMIT_REVIEW" ? button : secondaryButton} disabled={pending} onClick={() => open(action)}>
                    {pending && v2 && !dialog && (action === "SUBMIT_REVIEW" || action === "APPROVE_CASE") ? "Đang xử lý…" : actions[action]}
                  </button>}
              </li>)}
            </ul>
          </section>}
          {row.auditAvailable && <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">Nhật ký hồ sơ</h2>
            {v2 && row.audit.length === 0 && <p className="text-sm text-muted">Chưa có mục nhật ký để hiển thị.</p>}
            <ol className="space-y-3 text-sm">
              {row.audit.map((entry) => <li className="border-l-2 border-accent pl-3" key={entry.id}>
                <p className="font-semibold">{auditActions[entry.action] ?? "Cập nhật hồ sơ"}{!v2 && ` · Phiên bản ${entry.newVersion}`}</p>
                <p className="text-muted">{entry.actor?.displayNameMock ?? "Hệ thống giám sát"} · {caseDateLabel(entry.occurredAt)}</p>
                {entry.reason && <p className="wrap-anywhere">{displayCopy(entry.reason)}</p>}
              </li>)}
            </ol>
          </section>}
        </aside>
      </div>
      {dialog && <CaseDialog action={dialog} row={dialog === "RECOVER_PROCESSOR_ASSIGNMENT" ? recoveryRow ?? row : row}
        pending={pending} message={message} onClose={close} onReload={() => void reloadRecovery()} onSubmit={(action, form) => void act(action, form)} />}
    </>}
  </main>;
}
