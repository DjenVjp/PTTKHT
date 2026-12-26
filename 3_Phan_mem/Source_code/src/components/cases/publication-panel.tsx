"use client";

import { useRef, useState } from "react";
import type { PublicationStatus } from "../../../.local/prisma-client/enums";
import type { PublicationView } from "../../shared/publication";
import { displayCopy } from "../ui-copy";
import { button, card, dateLabel, errorMessage, intakeApi, IntakeApiError, jsonRequest, link, useIntake, vehicles } from "../intake/client";

const labels = { DRAFT: "Bản nháp", PENDING_APPROVAL: "Chờ duyệt" } satisfies Record<PublicationStatus, string>;

export function PublicationPanel({ caseId }: { caseId: string }) {
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [selection, setSelection] = useState<boolean>();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean; conflict?: boolean }>();
  const retry = useRef<{ input: string; key: string }>(null);
  const path = "/cases/" + caseId + "/publications";
  const query = useIntake<PublicationView>(path + "?page=" + page, refresh);
  const view = query?.data;
  const publication = view?.data;
  const selected = selection ?? (publication ? publication.latest.vehicleType !== null : true);
  const changed = Boolean(publication && selected !== (publication.latest.vehicleType !== null));
  const canWrite = Boolean(view && !view.meta.writeBlock && publication?.status !== "PENDING_APPROVAL");
  const reload = () => setRefresh((value) => value + 1);

  async function write(action: "create" | "edit" | "submit") {
    if (!view || pending || !canWrite || feedback?.conflict) return;
    const resource = "/publications/" + publication?.id;
    const target = action === "create" ? path : action === "submit" ? resource + "/submit" : resource;
    const payload = { expectedVersion: publication?.rowVersion ?? view.meta.caseVersion,
      ...(action !== "submit" && { includeVehicleType: selected }) };
    const input = JSON.stringify({ target, payload });
    if (retry.current?.input !== input) retry.current = { input, key: crypto.randomUUID() };
    const request = jsonRequest(action === "edit" ? "PATCH" : "POST", payload);
    request.headers = { ...request.headers, "Idempotency-Key": retry.current.key };
    setPending(true);
    setFeedback(undefined);
    try {
      await intakeApi(target, request);
      retry.current = null;
      setSelection(undefined);
      setPage(1);
      setFeedback({ message: action === "submit" ? "Đã gửi bản nội bộ để rà soát." : "Đã lưu bản nháp nội bộ." });
      reload();
    } catch (error) {
      setFeedback({ message: errorMessage(error), error: true, conflict: error instanceof IntakeApiError && error.status === 409 });
    } finally { setPending(false); }
  }

  return <section className={card + " space-y-4"} aria-labelledby="publication-title" aria-busy={pending || !query}>
    <h2 id="publication-title" className="text-lg font-semibold">Bản rà soát nội bộ</h2>
    {!query && <p role="status" className="text-sm text-muted">Đang tải bản rà soát…</p>}
    {query?.error && <div className="space-y-2">
      <p role="alert" className="text-sm text-danger">{query.error}</p>
      <button type="button" className={link} onClick={reload}>Thử tải lại</button>
    </div>}
    {view && <>
      <p className="text-sm text-muted">{displayCopy(view.meta.gateMessage)}</p>
      {view.meta.closed && <p className="text-sm font-semibold">Hồ sơ đã đóng. Chỉ xem lịch sử.</p>}
      {publication ? <div className="rounded-md border border-outline p-4">
        <h3 className="font-semibold">Xem trước nội bộ</h3>
        <p className="mt-1 text-sm">{labels[publication.status]} · Phiên bản nội dung {publication.latest.revision}</p>
        <p className="mt-2 text-sm text-muted">Trạng thái khi lưu · Đang giải quyết</p>
        {publication.latest.vehicleType && <p className="text-sm">Loại phương tiện · {vehicles[publication.latest.vehicleType]}</p>}
        <p className="text-sm text-muted">Lần xác minh dùng làm căn cứ {publication.latest.sourceRevision}</p>
        {publication.submittedAt && <p className="text-sm text-muted">Đã gửi rà soát lúc {dateLabel(publication.submittedAt)}</p>}
      </div> : <p className="text-sm text-muted">Chưa có bản rà soát.</p>}
      {canWrite ? <div className="space-y-3">
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 shrink-0 accent-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            checked={selected} disabled={pending} onChange={(event) => setSelection(event.target.checked)} />
          Đưa loại phương tiện vào bản xem trước
        </label>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={button} disabled={pending || feedback?.conflict || Boolean(publication && !changed)}
            onClick={() => void write(publication ? "edit" : "create")}>
            {publication ? "Lưu bản nháp" : "Tạo bản nháp"}
          </button>
          {publication && <button type="button" className={button} disabled={pending || changed || feedback?.conflict}
            onClick={() => void write("submit")}>Gửi rà soát</button>}
        </div>
        {publication && changed && <p className="text-sm text-muted">Lưu thay đổi trước khi gửi rà soát.</p>}
      </div> : (!view.meta.closed && <p className="text-sm text-muted">{view.meta.writeBlock && displayCopy(view.meta.writeBlock)}</p>)}
      {publication && <section className="space-y-2" aria-label="Lịch sử rà soát">
        <h3 className="font-semibold">Lịch sử rà soát</h3>
        <ol className="divide-y divide-outline text-sm">
          {publication.history.map((record) => <li key={record.revision} className="py-2">
            <span className="font-semibold">Phiên bản {record.revision}</span>
            {" · "}{dateLabel(record.recordedAt)}
            {record.vehicleType && <span className="block text-muted">{vehicles[record.vehicleType]}</span>}
          </li>)}
        </ol>
        {(page > 1 || view.page.hasMore) && <div className="flex gap-4">
          {page > 1 && <button type="button" className={link} disabled={pending} onClick={() => setPage(page - 1)}>Mới hơn</button>}
          {view.page.hasMore && <button type="button" className={link} disabled={pending} onClick={() => setPage(page + 1)}>Cũ hơn</button>}
        </div>}
      </section>}
    </>}
    {feedback && <div className="space-y-2">
      <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-danger" : "text-sm"}>{feedback.message}</p>
      {feedback.conflict && <button type="button" className={link} onClick={() => { setFeedback(undefined); reload(); }}>Tải lại bản rà soát</button>}
    </div>}
  </section>;
}
