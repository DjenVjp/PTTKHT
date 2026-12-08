"use client";

import { useRef, useState, type FormEvent } from "react";
import type { listPublicationEditions, readPublicationEdition } from "../../modules/publications/edition-queries";
import { displayCopy } from "../ui-copy";
import { button, card, dateLabel, errorMessage, field, intakeApi, IntakeApiError, jsonRequest, link, useIntake, vehicles } from "../intake/client";

type Overview = Awaited<ReturnType<typeof listPublicationEditions>>;
type Edition = Awaited<ReturnType<typeof readPublicationEdition>>;
type Action = keyof Overview["meta"]["blocked"];
const statusLabels = {
  DRAFT: "Bản nháp", PENDING_APPROVAL: "Chờ duyệt", PUBLISHED: "Đã phát hành nội bộ",
  WITHDRAWN: "Đã thu hồi", DISCARDED: "Đã bỏ",
};
const actionLabels: Record<Action, string> = {
  create: "Tạo bản nháp", edit: "Cập nhật bản nháp", submit: "Gửi duyệt",
  approve: "Duyệt và phát hành", withdraw: "Thu hồi bản phát hành", discard: "Bỏ bản này",
};
const reasons = {
  INCORRECT_DEMO_CONTENT: "Nội dung không đúng", DEMO_ENDED: "Đã hết thời gian thử nghiệm",
  SOURCE_OR_POLICY_CHANGED: "Nguồn dữ liệu hoặc chính sách đã thay đổi", SUBMITTER_INELIGIBLE: "Người gửi duyệt không còn đủ điều kiện",
  BASE_CHANGED: "Bản gốc đã thay đổi", ABANDONED: "Dừng xử lý bản này",
  CORRECT_DEMO_CONTENT: "Đính chính nội dung", REPLACED: "Đã được thay bản",
  MANUAL_WITHDRAWAL: "Thu hồi thủ công", VEHICLE_MISIDENTIFIED: "Nhận nhầm phương tiện",
};
const reasonOptions = {
  withdraw: ["INCORRECT_DEMO_CONTENT", "DEMO_ENDED"],
  discard: ["SOURCE_OR_POLICY_CHANGED", "SUBMITTER_INELIGIBLE", "BASE_CHANGED", "ABANDONED"],
} as const;
const effects = {
  create: "Bản nháp lấy nội dung từ dữ liệu đã đăng ký cho hồ sơ.",
  edit: "Bản nháp sẽ được cập nhật từ dữ liệu hiện tại.",
  submit: "Nội dung và người xử lý hiện tại sẽ được lưu để duyệt.",
  approve: "Bản đang xem sẽ được phát hành nội bộ sau khi duyệt.",
  withdraw: "Bản phát hành sẽ hết hiệu lực ngay khi thu hồi.",
  discard: "Bản này sẽ dừng xử lý và vẫn có trong lịch sử.",
};
const groups = { SIGNAL: "Tín hiệu", LANE: "Làn đường", SPEED: "Tốc độ" };
const reasonLabel = (code: string | null) => code ? reasons[code as keyof typeof reasons] : undefined;

function EditionPreview({ id, refresh, onReady }: { id: string; refresh: number; onReady?: (data: Edition["data"]) => void }) {
  const [before, setBefore] = useState<number>();
  const query = useIntake<Edition>("/publication-editions/" + id + (before ? "?before=" + before : ""), refresh);
  const value = query?.data?.data;
  if (!query) return <p role="status">Đang tải bản xem trước…</p>;
  if (query.error) return <p role="alert" className="text-danger">{query.error}</p>;
  if (!value) return null;
  const { preview } = value;
  const payload = preview.payload;
  return <section className="space-y-2 rounded-md border border-outline p-4" aria-label="Xem trước nội dung">
    <h3 className="font-semibold">Xem trước bản {value.editionNo}</h3>
    <p className="text-sm">{statusLabels[value.status]} · Phiên bản nội dung {preview.contentVersion}</p>
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="text-muted">Loại phương tiện</dt><dd>{vehicles[payload.vehicleType]}</dd></div>
      <div><dt className="text-muted">Biển số giả lập</dt><dd>{payload.demoPlate}</dd></div>
      <div><dt className="text-muted">Ngày xảy ra</dt><dd>{payload.violationDate.split("-").reverse().join("/")}</dd></div>
      <div><dt className="text-muted">Khu vực</dt><dd>Khu vực {payload.demoArea === "DEMO_AREA_A" ? "A" : "B"}</dd></div>
      <div><dt className="text-muted">Nhóm hành vi</dt><dd>{groups[payload.behaviorGroup]}</dd></div>
      <div><dt className="text-muted">Trạng thái thông báo</dt><dd>Đã ghi nhận gửi thử thông báo</dd></div>
    </dl>
    <p className="text-sm text-muted">Lần xác minh dùng làm căn cứ {preview.sourceRevision}</p>
    {value.approval && <p className="text-sm">Đã duyệt phiên bản {value.approval.contentVersion} lúc {dateLabel(String(value.approval.approvedAt))}</p>}
    {(value.endReason || value.endCode) && <p className="text-sm">{reasonLabel(value.endReason ?? value.endCode)}</p>}
    <div className="flex flex-wrap gap-3">
      {onReady && <button type="button" className={button} onClick={() => onReady(value)}>Xác nhận đã xem nội dung</button>}
      {before && <button type="button" className={link} onClick={() => setBefore(undefined)}>Phiên bản mới nhất</button>}
      {query.data?.meta.next && <button type="button" className={link} onClick={() => setBefore(query.data?.meta.next ?? undefined)}>
        Xem lịch sử nội dung cũ hơn
      </button>}
    </div>
    <ul className="space-y-1 text-sm" aria-label="Lịch sử nội dung">
      {value.history.map((revision) => <li key={revision.contentVersion}>Phiên bản {revision.contentVersion} · {dateLabel(String(revision.recordedAt))}</li>)}
    </ul>
  </section>;
}

export function PublicationEditionsPanel({ caseId }: { caseId: string }) {
  const [refresh, setRefresh] = useState(0);
  const [before, setBefore] = useState<number>();
  const [selectedId, setSelectedId] = useState<string>();
  const [preview, setPreview] = useState<Edition["data"]>();
  const [action, setAction] = useState<Action>();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean; conflict?: boolean }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<{ document: string; key: string }>(null);
  const conflictReason = useRef<{ action: Action; value: string }>(null);

  const listPath = "/cases/" + caseId + "/publication-editions";
  const query = useIntake<Overview>(listPath + (before ? "?before=" + before : ""), refresh);
  const overview = query?.data;
  const candidate = overview?.data.candidate;
  const slot = overview?.data.currentSlot;
  const labels = {
    ...actionLabels,
    ...(slot && { create: "Tạo bản đính chính" }),
    ...(candidate?.baseEditionId && { approve: "Duyệt thay bản" }),
  };
  const display = selectedId ?? candidate?.id ?? slot?.id ?? overview?.data.editions[0]?.id;
  const reload = () => { setPreview(undefined); setRefresh((value) => value + 1); setFeedback(undefined); };
  const approvalHint = !candidate || preview?.id !== candidate.id || preview.rowVersion !== candidate.rowVersion
    ? "Xem và xác nhận nội dung trước khi duyệt." : null;

  function open(action: Action) {
    setAction(action);
    setReason(conflictReason.current?.action === action ? conflictReason.current.value : "");
    conflictReason.current = null;
    setFeedback(undefined);
    dialog.current?.showModal();
  }

  function close() {
    dialog.current?.close();
    setAction(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !overview || pending || feedback?.conflict || overview.meta.blocked[action]) return;
    const edition = action === "withdraw" ? slot : candidate;
    const target = action === "create" ? listPath : "/publication-editions/" + edition?.id +
      (action === "edit" ? "" : "/" + action);
    const current = slot ? { id: slot.id, rowVersion: slot.rowVersion } : null;
    if (action !== "create" && !edition) return;
    if (action === "approve" && approvalHint) return;
    const payload = action === "create" ? { expectedCaseVersion: overview.meta.caseVersion, purpose: "INITIAL_NOTICE_UPDATE",
      expectedCurrent: current, ...(slot && { reason: "CORRECT_DEMO_CONTENT" }) } : {
      expectedVersion: edition?.rowVersion,
      ...((action === "submit" || action === "approve") && { contentVersion: edition?.currentContentVersion }),
      ...(action === "approve" && { expectedCurrent: current, previewDigest: preview?.preview.previewDigest }),
      ...((action === "withdraw" || action === "discard") && { reason }),
    };
    const document = JSON.stringify({ target, payload });
    if (retry.current?.document !== document) retry.current = { document, key: crypto.randomUUID() };
    const request = jsonRequest(action === "edit" ? "PATCH" : "POST", payload);
    request.headers = { ...request.headers, "Idempotency-Key": retry.current.key };
    setPending(true);
    setFeedback(undefined);
    try {
      const result = await intakeApi<{ data: { id: string } }>(target, request);
      retry.current = null;
      close();
      setBefore(undefined);
      setSelectedId(result.data.id);
      reload();
      setFeedback({ text: "Đã cập nhật bản phát hành nội bộ." });
    } catch (error) {
      setFeedback({ text: errorMessage(error), error: true, conflict: error instanceof IntakeApiError && error.status === 409 });
    } finally { setPending(false); }
  }

  const actions: Action[] = ["create", ...(candidate?.status === "DRAFT" ? ["edit", "submit"] as const : []),
    ...(candidate?.status === "PENDING_APPROVAL" ? ["approve"] as const : []),
    ...(slot ? ["withdraw"] as const : []), ...(candidate ? ["discard"] as const : [])];
  const requestReason = action === "withdraw" || action === "discard" ? reasonOptions[action] : null;
  return <section className={card + " space-y-4"} aria-labelledby="publication-editions-heading" aria-busy={!query || pending}>
    <h2 id="publication-editions-heading" className="text-lg font-semibold">Phát hành nội bộ</h2>
    <p className="text-xs text-muted">Bản phát hành minh họa</p>
    {!query && <p role="status">Đang tải các bản phát hành…</p>}
    {query?.error && <div className="space-y-2"><p role="alert" className="text-danger">{query.error}</p>
      <button type="button" className={link} onClick={reload}>Tải lại</button></div>}
    {overview && <>
      <p className="text-sm">{slot ? "Bản phát hành hiện tại · Bản " + slot.editionNo +
        (overview.data.effectivePublicationId ? " đang hiệu lực" : " đã hết hiệu lực") : "Chưa có bản phát hành nội bộ."}</p>
      {candidate && <p className="text-sm">Bản đang xử lý · Bản {candidate.editionNo} · {statusLabels[candidate.status]}</p>}
      {display && <EditionPreview key={display} id={display} refresh={refresh}
        onReady={display === candidate?.id && overview.meta.blocked.approve === null ? setPreview : undefined} />}
      <section className="space-y-2" aria-label="Lịch sử phát hành">
        <h3 className="font-semibold">Lịch sử phát hành</h3>
        {overview.data.editions.length === 0 && <p className="text-sm text-muted">Chưa có phiên bản.</p>}
        {overview.data.editions.map((edition) => <button type="button" key={edition.id} className={link + " mr-4"}
          aria-pressed={display === edition.id} onClick={() => { setSelectedId(edition.id); setPreview(undefined); }}>
          Bản {edition.editionNo} · {statusLabels[edition.status]}
        </button>)}
        {before && <button type="button" className={link + " mr-4"} onClick={() => setBefore(undefined)}>Lịch sử mới nhất</button>}
        {overview.meta.next && <button type="button" className={link} onClick={() => setBefore(overview.meta.next ?? undefined)}>Lịch sử cũ hơn</button>}
      </section>
      <div className="flex flex-wrap gap-3">
        {actions.map((item) => {
          const block = overview.meta.blocked[item] ?? (item === "approve" ? approvalHint : null);
          return <div key={item} className="max-w-xs space-y-1">
            <button type="button" className={button} disabled={pending || Boolean(block)} onClick={() => open(item)}
              aria-describedby={block ? "publication-block-" + item : undefined}>
              {labels[item]}
            </button>
            {block && <p id={"publication-block-" + item} className="text-sm text-muted">{displayCopy(block)}</p>}
          </div>;
        })}
      </div>
    </>}
    {feedback && !action && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-danger" : ""}>{feedback.text}</p>}
    <dialog ref={dialog} aria-labelledby="edition-confirm-heading"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) close();
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border border-outline bg-surface p-5 backdrop:bg-black/45">
      {action && <form className="space-y-3" onSubmit={submit}>
        <h3 id="edition-confirm-heading" className="text-lg font-semibold">{labels[action]}</h3>
        <p className="text-sm">{action === "approve" && candidate?.baseEditionId ?
          "Bản đang xem sẽ thay thế bản đang phát hành." : effects[action]}</p>
        {requestReason && <label className="block text-sm font-semibold">Lý do
          <select className={field} value={reason} required onChange={(event) => setReason(event.target.value)}>
            <option value="">Chọn lý do</option>
            {requestReason.map((code) => <option key={code} value={code}>{reasons[code]}</option>)}
          </select>
        </label>}
        {feedback && <p role="alert" className="text-danger">{feedback.text}</p>}
        <div className="flex flex-wrap gap-3">
          <button className={button} disabled={pending || feedback?.conflict}>{pending ? "Đang lưu…" : "Xác nhận"}</button>
          {feedback?.conflict && <button type="button" className={link} onClick={() => {
            conflictReason.current = { action, value: reason };
            close();
            reload();
          }}>Tải lại dữ liệu</button>}
          <button type="button" className={link} disabled={pending} onClick={close}>Hủy</button>
        </div>
      </form>}
    </dialog>
  </section>;
}
