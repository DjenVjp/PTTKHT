"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { listNotices } from "../../modules/notifications/queries";
import { ADMIN_REFERENCE_HTML_PATTERN } from "../../shared/admin-codes";
import { caseDateLabel } from "../cases/client";
import { displayCopy } from "../ui-copy";
import { button, card, errorMessage, field, intakeApi, jsonRequest, link, useIntake } from "../intake/client";

type Json<T> = T extends Date ? string : T extends object ? { [Key in keyof T]: Json<T[Key]> } : T;
type Listing = Json<Awaited<ReturnType<typeof listNotices>>>;
type Notice = Listing["data"][number];
const states = {
  DRAFT: "Bản nháp", PENDING_APPROVAL: "Chờ duyệt thông báo", RETURNED: "Đã trả để sửa",
  APPROVED: "Đã duyệt thông báo", ISSUED: "Đã phát hành nội bộ", VOIDED: "Đã hủy",
};
const titles = {
  create: "Soạn thông báo", edit: "Sửa thông báo", submit: "Gửi duyệt thông báo", approve: "Duyệt thông báo",
  return: "Trả thông báo", issue: "Phát hành nội bộ", dispatch: "Ghi kết quả gửi thử",
};
type Action = keyof typeof titles;
const confirmations: Record<Action, string> = {
  create: "Đã lưu bản nháp thông báo.", edit: "Đã cập nhật thông báo.", submit: "Đã gửi thông báo để duyệt.",
  approve: "Đã duyệt thông báo.", return: "Đã trả thông báo để chỉnh sửa.", issue: "Đã phát hành nội bộ.",
  dispatch: "Đã ghi kết quả gửi thử.",
};
const events: Record<string, string> = {
  CREATE_NOTICE: titles.create, EDIT_NOTICE: titles.edit, SUBMIT_NOTICE: titles.submit, APPROVE_NOTICE: titles.approve,
  RETURN_NOTICE: titles.return, ISSUE_NOTICE: titles.issue, RECORD_DISPATCH: titles.dispatch,
};
const channels = { SIMULATED_POST: "Bưu điện", SIMULATED_IN_PERSON: "Trực tiếp" };
const outcomes = { PENDING: "Chờ kết quả gửi thử", FAILED: "Gửi thử thất bại", SUCCESS: "Gửi thử thành công" };
const secondary = "rounded-md border border-action px-3 py-2 font-semibold text-action focus-visible:outline-2 focus-visible:outline-action";

function NoticeDialog({ action, notice, recipients, pending, block, message, onClose, onReload, onSubmit, v2CaseNumber }: {
  v2CaseNumber?: string;
  action: Action; notice?: Notice; recipients: Listing["meta"]["recipients"]; pending: boolean; block: string | null;
  message: string; onClose: () => void; onReload: () => void; onSubmit: (form: FormData) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const v2 = Boolean(v2CaseNumber);
  const [outcome, setOutcome] = useState(v2 ? "SUCCESS" : "FAILED");
  useEffect(() => { dialog.current?.showModal(); }, []);
  const drafting = action === "create" || action === "edit";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit(new FormData(event.currentTarget));
  }
  return <dialog ref={dialog} aria-labelledby="notice-dialog-title" onClose={onClose}
    onCancel={(event) => { if (pending) event.preventDefault(); }}
    className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-lg border border-outline bg-surface p-5 text-ink backdrop:bg-black/45">
    <h2 id="notice-dialog-title" className="text-lg font-semibold">{v2 && action === "dispatch" ? "Ghi kết quả gửi thông báo" : titles[action]}</h2>
    {drafting && <p className="mt-2 text-sm text-muted">Nhập nội dung thông báo gửi đến chủ phương tiện hoặc người liên quan.</p>}
    {action === "issue" && <p className="mt-2 text-sm text-muted">Phát hành nội bộ sẽ khóa nội dung. Kết quả gửi được ghi nhận riêng.</p>}
    {action === "dispatch" && <p className="mt-2 text-sm text-muted">Nếu gửi thành công, hồ sơ sẽ chuyển sang Chờ liên hệ giải quyết và hiển thị trên cổng tra cứu.</p>}
    <form onSubmit={submit} autoComplete="off" className="mt-4 space-y-4" aria-busy={pending}>
      {drafting && <>
        <label className="block space-y-1 text-sm font-semibold">Đầu mối nhận
          <select className={field} name="recipientCode" defaultValue={notice?.recipientSnapshot.code ?? (v2CaseNumber ? "DEMO-DESK" : "")} required>
            <option value="">Chọn đầu mối</option>
            {recipients.map(({ code, label }) => <option value={code} key={code}>{displayCopy(label)}</option>)}
          </select>
        </label>
        <label className="block space-y-1 text-sm font-semibold">Nội dung thông báo
          <textarea className={field} name="content" defaultValue={notice?.content ?? (v2CaseNumber ?
            `Mời chủ phương tiện hoặc người liên quan đến đối chiếu bản ghi và chứng cứ của hồ sơ ${v2CaseNumber} tại đơn vị giải quyết.` : undefined)}
            required maxLength={2000} rows={5} />
        </label>
      </>}
      {action === "return" && <label className="block space-y-1 text-sm font-semibold">Lý do trả thông báo
        <textarea className={field} name="reason" required maxLength={500} rows={3} />
      </label>}
      {action === "dispatch" && <>
        <label className="block space-y-1 text-sm font-semibold">{v2 ? "Hình thức gửi" : "Kênh gửi thử"}
          <select className={field} name="channel" defaultValue={v2 ? "SIMULATED_IN_PERSON" : "SIMULATED_POST"}>
            {Object.entries(channels).map(([code, label]) => <option value={code} key={code}>{label}</option>)}
          </select>
        </label>
        <label className="block space-y-1 text-sm font-semibold">{v2 ? "Kết quả gửi" : "Kết quả gửi thử"}
          <select className={field} name="outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)}>
            <option value="FAILED">{v2 ? "Gửi chưa thành công" : "Gửi thử thất bại"}</option>
            <option value="SUCCESS">{v2 ? "Đã gửi thành công" : "Gửi thử thành công"}</option>
          </select>
        </label>
        {outcome === "FAILED" && <label className="block space-y-1 text-sm font-semibold">Lý do gửi thất bại
          <textarea className={field} name="failureReason" required maxLength={500} rows={3} />
        </label>}
        <label className="block space-y-1 text-sm font-semibold">Mã ghi nhận {outcome === "FAILED" && "(nếu có)"}
          <input className={field} name="referenceMock" required={outcome === "SUCCESS"} maxLength={45}
            spellCheck={false} defaultValue={v2CaseNumber ? "TB-HN-" + v2CaseNumber : undefined}
            pattern={ADMIN_REFERENCE_HTML_PATTERN} aria-describedby="notice-reference-format" />
          <span id="notice-reference-format" className="block font-normal text-muted">
            {v2 ? "Định dạng mã hành chính, ví dụ: TB-HN-HS-01 (chữ in hoa, số và dấu gạch nối)." : "Bắt đầu bằng TB-HN- hoặc DEMO-, sau đó nhập chữ in hoa, số hoặc dấu gạch nối."}
          </span>
        </label>
      </>}
      {message && <p role="alert" className="text-sm text-danger">{message}</p>}
      {block && <p className="text-sm text-muted">{displayCopy(block)}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button className={button} disabled={pending || Boolean(block)}>{pending ? "Đang lưu…" : "Xác nhận"}</button>
        <button type="button" className={link} disabled={pending} onClick={() => dialog.current?.close()}>Hủy</button>
        {message && <button type="button" className={link} disabled={pending} onClick={onReload}>Tải lại dữ liệu</button>}
      </div>
    </form>
  </dialog>;
}

export function NoticePanel({ caseId, onCaseChanged, v2CaseNumber }: {
  caseId: string; onCaseChanged: (message: string, sent: boolean) => void; v2CaseNumber?: string;
}) {
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<{ action: Action; initial?: Notice; recipients: Listing["meta"]["recipients"] }>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const retry = useRef<{ payload: string; key: string }>(null);
  const path = "/cases/" + caseId + "/notices";
  const listing = useIntake<Listing>(path, revision);
  const currentNotice = listing?.data?.data.find((entry) => entry.id === dialog?.initial?.id);
  const reload = () => setRevision((value) => value + 1);

  const v2 = Boolean(v2CaseNumber);
  const directActions: Action[] = ["submit", "approve", "issue"];

  function open(action: Action, notice?: Notice) {
    setMessage("");
    setConfirmation("");
    if (v2 && notice && directActions.includes(action)) {
      void mutate(new FormData(), action, notice);
      return;
    }
    setDialog({ action, initial: notice, recipients: listing?.data?.meta.recipients ?? [] });
  }

  async function mutate(form: FormData, directAction?: Action, directNotice?: Notice) {
    const action = directAction ?? dialog?.action;
    const targetNotice = directNotice ?? currentNotice;
    if (!action || !listing?.data || pending) return;
    const version = action === "create" ? listing.data.meta.caseVersion : targetNotice?.version;
    if (version === undefined) return;
    const body = { ...Object.fromEntries([...form].filter(([, value]) => value !== "")), expectedVersion: version };
    let target = path;
    if (targetNotice) {
      const suffix = action === "dispatch" ? "dispatch-attempts" : action;
      target = "/notices/" + targetNotice.id + (action === "edit" ? "" : "/" + suffix);
    }
    const options = jsonRequest(action === "edit" ? "PATCH" : "POST", body);
    if (action === "approve" || action === "issue" || action === "dispatch") {
      const payload = target + options.body;
      if (retry.current?.payload !== payload) retry.current = { payload, key: crypto.randomUUID() };
      options.headers = { ...options.headers, "Idempotency-Key": retry.current.key };
    }
    setPending(true);
    setMessage("");
    try {
      await intakeApi(target, options);
      setDialog(undefined);
      retry.current = null;
      const sent = action === "dispatch" && form.get("outcome") === "SUCCESS";
      const saved = v2 && action === "dispatch" ? "Đã ghi nhận kết quả gửi thông báo." : confirmations[action];
      if (action === "create" || sent) onCaseChanged(saved, sent);
      else { setConfirmation(saved); reload(); }
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const meta = listing?.data?.meta;
  const notices = listing?.data?.data;
  let dialogBlock = "Đang tải thông tin…";
  if (dialog && meta) {
    dialogBlock = (dialog.action === "create" ? meta.createBlock : currentNotice?.commands[dialog.action]) ?? "";
    if (dialog.action !== "create" && !currentNotice) dialogBlock = "Thông báo không còn khả dụng.";
  }
  return <section className={card + " min-w-0"} aria-labelledby="notice-heading">
    <h2 id="notice-heading" className="text-lg font-semibold">Thông báo vi phạm</h2>
    {confirmation && <p className="mt-3 text-sm" role="status">{confirmation}</p>}
    {message && !dialog && <p className="mt-3 text-sm text-danger" role="alert">{message}</p>}
    {!listing && <p className="mt-3 text-sm" role="status">Đang tải thông báo…</p>}
    {listing?.error && <div className="mt-3" role="alert"><p className="text-danger">{listing.error}</p>
      <button className={link} onClick={reload}>Tải lại thông báo</button>
    </div>}
    {notices?.length === 0 && <div className="mt-4 space-y-2">
      <p className="text-sm text-muted">Chưa có thông báo cho hồ sơ này.</p>
      {meta?.createBlock ? <p className="text-sm text-muted">{displayCopy(meta.createBlock)}</p> :
        <button className={button} onClick={() => open("create")}>{titles.create}</button>}
    </div>}
    {notices?.map((notice) => <article key={notice.id} className="mt-4 space-y-4 border-t border-outline pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{notice.noticeNumber}</h3>
        <span data-testid="notice-state" className="rounded border border-outline px-2 py-1 text-sm font-semibold">{states[notice.status]}</span>
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-muted">Đầu mối nhận</dt><dd>{displayCopy(notice.recipientSnapshot.label)} · {displayCopy(notice.recipientSnapshot.destination)}</dd></div>
        {!v2 && <div><dt className="text-muted">Nguồn</dt><dd>{displayCopy(notice.recipientSnapshot.source)}</dd></div>}
        <div><dt className="text-muted">Phát hành</dt><dd>{notice.issuedAt ? caseDateLabel(notice.issuedAt) : "Chưa phát hành"}</dd></div>
        <div><dt className="text-muted">{v2 ? "Lần gửi gần nhất" : "Lần gửi thử gần nhất"}</dt><dd>{notice.attempts[0] ? caseDateLabel(notice.attempts[0].attemptedAt) : (v2 ? "Chưa gửi" : "Chưa gửi thử")}</dd></div>
        {notice.approvedBy && <div><dt className="text-muted">Người duyệt</dt><dd>{notice.approvedBy.displayNameMock}</dd></div>}
      </dl>
      <p className="whitespace-pre-wrap wrap-anywhere text-sm">{notice.issuedSnapshot?.content ?? notice.content}</p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(notice.commands) as (keyof Notice["commands"])[]).map((action) => notice.commands[action] === null &&
          <button key={action} disabled={pending} className={v2 && (action === "submit" || action === "approve" || action === "issue" || action === "dispatch") ? button : secondary}
            onClick={() => open(action, notice)}>
            {v2 && action === "dispatch" ? "Ghi kết quả gửi thông báo" : titles[action]}
          </button>)}
      </div>
      {notice.status === "DRAFT" && !notice.commands.edit && notice.commands.submit &&
        <p className="text-sm text-muted">{displayCopy(notice.commands.submit)}</p>}
      <section aria-label={v2 ? "Lịch sử gửi thông báo" : "Lịch sử gửi thử"}>
        <h4 className="mb-2 font-semibold">{v2 ? "Lịch sử gửi thông báo" : "Các lần gửi thử"}</h4>
        {notice.attempts.length === 0 && <p className="text-sm text-muted">{v2 ? "Chưa ghi nhận lần gửi nào." : "Chưa ghi nhận lần gửi thử nào."}</p>}
        <ol className="divide-y divide-outline text-sm">
          {notice.attempts.map((attempt) => <li key={attempt.id} className="space-y-1 py-2">
            <p className="font-semibold">{v2 ? (attempt.status === "SUCCESS" ? "Đã gửi thành công" : attempt.status === "FAILED" ? "Gửi chưa thành công" : "Chờ kết quả gửi") : outcomes[attempt.status]} · {channels[attempt.channel]}</p>
            <p className="text-muted">{caseDateLabel(attempt.resultAt)} · {attempt.recordedBy.displayNameMock}</p>
            {attempt.failureReason && <p className="wrap-anywhere">{attempt.failureReason}</p>}
            {attempt.referenceMock && <p className="wrap-anywhere">Mã ghi nhận {attempt.referenceMock}</p>}
          </li>)}
        </ol>
      </section>
      <section aria-label="Nhật ký thông báo">
        <h4 className="mb-2 font-semibold">Nhật ký thông báo</h4>
        <ol className="space-y-2 text-sm">
          {notice.history.map((entry) => <li key={entry.id} className="border-l-2 border-accent pl-3">
            <p className="font-semibold">{v2 && entry.action === "RECORD_DISPATCH" ? "Ghi kết quả gửi thông báo" : events[entry.action]}{!v2 && ` · Phiên bản ${entry.newVersion}`}</p>
            <p className="text-muted">{entry.actor?.displayNameMock} · {caseDateLabel(entry.occurredAt)}</p>
            {entry.reason && <p className="wrap-anywhere">{entry.reason}</p>}
          </li>)}
        </ol>
      </section>
    </article>)}
    {dialog && <NoticeDialog action={dialog.action} notice={dialog.initial} recipients={dialog.recipients}
      v2CaseNumber={v2CaseNumber} pending={pending} block={dialogBlock || null} message={message} onClose={() => setDialog(undefined)}
      onReload={reload} onSubmit={(form) => void mutate(form)} />}
  </section>;
}
