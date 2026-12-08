"use client";

import { type FormEvent, type ReactNode, useRef, useState } from "react";
import {
  button, card, dateLabel, errorMessage, field, IntakeApiError, intakeApi, link, useIntake,
} from "@/components/intake/client";
import type { listLegalRules, readLegalRule } from "@/modules/legal/queries";

type RuleList = Awaited<ReturnType<typeof listLegalRules>>;
type DetailPage = Awaited<ReturnType<typeof readLegalRule>>;
type Revision = DetailPage["history"][number];
type Result = { ruleId: string; version: number; revision: number; replayed: boolean };
type Mutation = { path: string; method: "POST" | "PATCH"; body: object };

const catalogPath = "/legal/rules";
const adminPath = "/admin/legal-rules";
const quietButton = "min-h-10 rounded-md border border-outline px-3 py-2 font-semibold text-action focus-visible:outline-2 focus-visible:outline-action disabled:opacity-60";
const reviewLabels = { REVIEWED_INTERNAL: "Đã rà soát nội bộ", NEEDS_CHANGES: "Cần chỉnh sửa" } as const;
const reviewLabel = (review: { outcome: keyof typeof reviewLabels } | null) => review ? reviewLabels[review.outcome] : "Chờ rà soát";

function LoadProblem({ error, retry }: { error?: string; retry: () => void }) {
  return error ? <div className="space-y-2">
    <p role="alert">{error}</p><button type="button" className={quietButton} onClick={retry}>Thử lại</button>
  </div> : <p role="status">Đang tải danh mục…</p>;
}

function MutationForm({ children, execute, saved, submitLabel, refresh, blocked }: {
  children: ReactNode; execute: (form: FormData) => Mutation; saved: (result: Result) => void;
  submitLabel: string; refresh?: () => Promise<void>; blocked?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; conflict: boolean }>();
  const receiptKey = useRef<{ payload: string; value: string }>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { path, method, body } = execute(new FormData(event.currentTarget));
    const json = JSON.stringify(body);
    const payload = method + path + json;
    if (receiptKey.current?.payload !== payload) receiptKey.current = { payload, value: crypto.randomUUID() };
    setBusy(true);
    setProblem(undefined);
    try {
      const result = await intakeApi<{ data: Result }>(path, {
        method, body: json,
        headers: { "Content-Type": "application/json", "Idempotency-Key": receiptKey.current.value },
      });
      saved(result.data);
    } catch (error) {
      setProblem({ message: errorMessage(error), conflict: error instanceof IntakeApiError && error.status === 409 && Boolean(refresh) });
    } finally {
      setBusy(false);
    }
  }
  async function refreshAfterConflict() {
    setBusy(true);
    try {
      await refresh?.();
      setProblem(undefined);
    } catch (error) {
      setProblem({ message: errorMessage(error), conflict: true });
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={submit} className="space-y-3">
    <fieldset disabled={busy} className="min-w-0 space-y-3">{children}</fieldset>
    {problem && <p role="alert" className="rounded-md bg-surface-muted p-3">{problem.message}</p>}
    {problem?.conflict && <button type="button" className={quietButton} disabled={busy} onClick={refreshAfterConflict}>
      Đối chiếu bản hiện tại
    </button>}
    <button className={button} disabled={busy || blocked || problem?.conflict}>
      {busy ? "Đang xử lý…" : submitLabel}
    </button>
  </form>;
}

function ReasonField({ label = "Lý do" }: { label?: string }) {
  return <label className="block text-sm font-semibold">{label}
    <textarea name="reason" required maxLength={500} rows={2} className={field} />
  </label>;
}

function RuleEditor({ revision }: { revision?: Revision }) {
  return <>
    <label className="block text-sm font-semibold">Tiêu đề
      <input className={field} name="title" required maxLength={160} defaultValue={revision?.title} />
    </label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-semibold">Mã văn bản
        <input className={field} name="documentCode" required maxLength={120} defaultValue={revision?.documentCode} />
      </label>
      <label className="block text-sm font-semibold">Dẫn chiếu
        <input className={field} name="citation" required maxLength={240} defaultValue={revision?.citation} />
      </label>
    </div>
    <label className="block text-sm font-semibold">URL nguồn HTTPS
      <input className={field} type="url" name="sourceUrl" required maxLength={500} defaultValue={revision?.sourceUrl} />
    </label>
    <label className="block text-sm font-semibold">Ghi chú tham chiếu
      <textarea className={field} name="notes" maxLength={800} rows={2} defaultValue={revision?.notes ?? ""} />
    </label>
    <ReasonField />
  </>;
}

function RevisionView({ revision }: { revision: Revision }) {
  return <article className="min-w-0 space-y-2 wrap-anywhere">
    <h3 className="font-semibold">Phiên bản {revision.revision} · {revision.title}</h3>
    <p>{revision.documentCode} · {revision.citation}</p>
    <p className="text-sm">{revision.sourceUrl}</p>
    {revision.notes && <p className="whitespace-pre-wrap text-sm">{revision.notes}</p>}
    <p className="text-sm text-muted">{revision.savedBy.displayNameMock} · <time dateTime={String(revision.savedAt)}>{dateLabel(String(revision.savedAt))}</time> · {revision.reason}</p>
    <div className="rounded-md bg-surface-muted px-3 py-2 text-sm">
      <p className="font-semibold">{reviewLabel(revision.review)}</p>
      {revision.review && <p>{revision.review.reviewedBy.displayNameMock} · {dateLabel(String(revision.review.reviewedAt))} · {revision.review.reason}</p>}
    </div>
  </article>;
}

function HistoryPage({ page, older }: { page: DetailPage; older: (before: number) => void }) {
  const { nextBefore } = page;
  return <>
    {page.history.length === 0 && <p className="text-sm text-muted">Chưa có phiên bản trước.</p>}
    <ul className="divide-y divide-outline">{page.history.map((revision) =>
      <li key={revision.revision} className="py-3"><RevisionView revision={revision} /></li>)}</ul>
    {nextBefore && <button className={quietButton} onClick={() => older(nextBefore)}>Phiên bản cũ hơn</button>}
  </>;
}

function OlderHistory({ ruleId, before, older }: { ruleId: string; before: number; older: (before: number) => void }) {
  const [attempt, setAttempt] = useState(0);
  const loaded = useIntake<DetailPage>(`${catalogPath}/${ruleId}?before=${before}`, attempt);
  return loaded?.data ? <HistoryPage page={loaded.data} older={older} /> :
    <LoadProblem error={loaded?.error} retry={() => setAttempt(attempt + 1)} />;
}

function History({ ruleId, firstPage }: { ruleId: string; firstPage: DetailPage }) {
  const [before, setBefore] = useState<number>();
  return <section className={card} aria-label="Lịch sử phiên bản">
    <h2 className="mb-3 font-semibold">Lịch sử phiên bản</h2>
    {before ? <>
      <button className={link} onClick={() => setBefore(undefined)}>Về đầu lịch sử</button>
      <OlderHistory ruleId={ruleId} before={before} older={setBefore} />
    </> : <HistoryPage page={firstPage} older={setBefore} />}
  </section>;
}

function ReplacementPicker({ ruleId }: { ruleId: string }) {
  const [cursor, setCursor] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<{ id: string; title: string }>();
  const page = useIntake<RuleList>(catalogPath + "?openOnly=true" + (cursor ? "&cursor=" + cursor : ""), attempt);
  return <details className="rounded-md border border-outline p-3">
    <summary className="cursor-pointer font-semibold">Bản thay thế tùy chọn</summary>
    <input type="hidden" name="replacementId" value={selected?.id ?? ""} />
    {selected && <p className="mt-2 wrap-anywhere">{selected.title} <button className={link} type="button" onClick={() => setSelected(undefined)}>Bỏ chọn</button></p>}
    {page?.data ? <div className="mt-2 flex flex-wrap gap-2">
      {page.data.data.filter(({ id }) => id !== ruleId).map(({ id, current }) =>
        <button key={id} aria-pressed={id === selected?.id} type="button" className={quietButton + " max-w-full wrap-anywhere"}
          onClick={() => setSelected({ id, title: current.title })}>{current.title}</button>)}
      {page.data.data.every(({ id }) => id === ruleId) && <p>Trang này chưa có bản thay thế để chọn.</p>}
      {cursor && <button type="button" className={link} onClick={() => setCursor(null)}>Về trang đầu</button>}
      {page.data.page.nextCursor && <button type="button" className={link} onClick={() => setCursor(page.data?.page.nextCursor ?? null)}>Xem thêm bản mở</button>}
    </div> : <LoadProblem error={page?.error} retry={() => setAttempt(attempt + 1)} />}
  </details>;
}

function RuleDetails({ initial, open, changed }: { initial: DetailPage; open: (id: string) => void; changed: (message: string) => void }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [mode, setMode] = useState<"edit" | "review" | "archive" | "verifyDemo">();
  const [reloadError, setReloadError] = useState<string>();
  const { data } = snapshot;
  const replacement = data.replacement;
  const path = catalogPath + "/" + data.id;
  const writePath = adminPath + "/" + data.id;
  async function refresh() {
    setSnapshot(await intakeApi<DetailPage>(path));
    setReloadError(undefined);
  }
  function saved(message: string) {
    setMode(undefined);
    changed(message);
    void refresh().catch((error) => setReloadError(errorMessage(error)));
  }
  return <div className="space-y-4">
    <section className={card + " space-y-3"}>
      <h2 className="text-lg font-semibold">Chi tiết bản ghi</h2>
      <p className="text-sm font-semibold">Pháp lý · Chờ xác minh</p>
      {data.demoVerifiedCase && <p className="text-sm font-semibold">Chấp nhận cho minh họa · {data.demoVerifiedCase}</p>}
      <RevisionView revision={data.current} />
      {data.archivedAt && <p className="wrap-anywhere text-sm">
        Đã lưu trữ · {data.archivedBy?.displayNameMock} · {dateLabel(String(data.archivedAt))} · {data.archiveReason}
      </p>}
      {replacement && <button className={link + " wrap-anywhere"} onClick={() => open(replacement.id)}>
        Bản thay thế · {replacement.current.title}
      </button>}
      {!mode && <div className="flex flex-wrap gap-2">
        {data.canEdit && <button className={button} onClick={() => setMode("edit")}>Sửa bản ghi</button>}
        {data.canReview && <button className={button} onClick={() => setMode("review")}>Rà soát phiên bản</button>}
        {data.demoCases.length > 0 && <button className={button} onClick={() => setMode("verifyDemo")}>Xác minh căn cứ mô phỏng</button>}
        {data.canArchive && <button className={quietButton} onClick={() => setMode("archive")}>Lưu trữ bản ghi</button>}
      </div>}
      {data.reviewBlock && <p className="text-sm text-muted">{data.reviewBlock}</p>}
      {reloadError && <LoadProblem error={reloadError} retry={() => void refresh().catch((error) => setReloadError(errorMessage(error)))} />}
    </section>
    {mode && <section aria-label="Thao tác với bản ghi" className={card + " space-y-3"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{{ edit: "Lưu phiên bản mới", review: `Rà soát phiên bản ${data.currentRevision}`,
          archive: "Xác nhận lưu trữ", verifyDemo: "Xác minh căn cứ mô phỏng" }[mode]}</h2>
        <button className={quietButton} onClick={() => setMode(undefined)}>Hủy thao tác</button>
      </div>
      {mode === "edit" && <MutationForm refresh={refresh} blocked={!data.canEdit} submitLabel="Lưu phiên bản"
        execute={(form) => ({ path: writePath, method: "PATCH", body: { ...Object.fromEntries(form), expectedVersion: data.version } })}
        saved={() => saved("Đã lưu phiên bản mới.")}>
        <RuleEditor revision={data.current} />
      </MutationForm>}
      {mode === "review" && <MutationForm refresh={refresh} blocked={!data.canReview} submitLabel="Ghi nhận rà soát"
        execute={(form) => ({ path: path + "/reviews", method: "POST",
          body: { ...Object.fromEntries(form), expectedVersion: data.version, expectedRevision: data.currentRevision } })}
        saved={() => saved("Đã ghi nhận kết quả rà soát nội bộ.")}>
        <label className="block text-sm font-semibold">Kết quả rà soát
          <select className={field} name="outcome" required defaultValue="">
            <option value="" disabled>Chọn kết quả</option>
            {Object.entries(reviewLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <ReasonField label="Nhận xét rà soát" />
      </MutationForm>}
      {mode === "verifyDemo" && <MutationForm refresh={refresh} blocked={!data.demoCases.length} submitLabel="Chấp nhận cho minh họa"
        execute={(form) => ({ path: path + "/verify", method: "POST",
          body: { ...Object.fromEntries(form), expectedVersion: data.version, expectedRevision: data.currentRevision } })}
        saved={() => saved("Đã chấp nhận căn cứ cho hồ sơ minh họa.")}>
        <label className="block text-sm font-semibold">Hồ sơ mô phỏng
          <select className={field} name="caseId" required defaultValue="">
            <option value="" disabled>Chọn hồ sơ đã đăng ký</option>
            {data.demoCases.map(({ id, caseNumber, plateObserved }) => <option key={id} value={id}>{caseNumber} · {plateObserved}</option>)}
          </select>
        </label>
        <ReasonField label="Lý do xác minh mô phỏng" />
      </MutationForm>}
      {mode === "archive" && <MutationForm refresh={refresh} blocked={!data.canArchive} submitLabel="Xác nhận lưu trữ"
        execute={(form) => ({ path: writePath + "/archive", method: "POST", body: {
          expectedVersion: data.version, reason: form.get("reason"), ...(form.get("replacementId") ? { replacementId: form.get("replacementId") } : {}),
        } })}
        saved={() => saved("Đã lưu trữ bản ghi.")}>
        <p className="text-sm">Bản ghi sẽ chỉ đọc và giữ toàn bộ lịch sử.</p>
        <ReasonField label="Lý do lưu trữ" />
        <ReplacementPicker ruleId={data.id} />
      </MutationForm>}
    </section>}
    <History key={data.version} ruleId={data.id} firstPage={snapshot} />
  </div>;
}

function OpenRule({ id, open, changed }: { id: string; open: (id: string) => void; changed: (message: string) => void }) {
  const [attempt, setAttempt] = useState(0);
  const result = useIntake<DetailPage>(`${catalogPath}/${id}`, attempt);
  return result?.data ? <RuleDetails initial={result.data} open={open} changed={changed} /> :
    <LoadProblem error={result?.error} retry={() => setAttempt(attempt + 1)} />;
}

export function LegalCatalog() {
  const [ruleId, setRuleId] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [cursors, setCursors] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState("");
  const cursor = cursors.at(-1);
  const list = useIntake<RuleList>(catalogPath + (cursor ? "?cursor=" + cursor : ""), revision);
  const nextCursor = list?.data?.page.nextCursor;
  const changed = (message: string) => { setStatus(message); setRevision((value) => value + 1); };
  return <div className="space-y-4">
    <p className="rounded-md border border-outline bg-surface p-3 text-sm">
      Các căn cứ trong danh mục đang chờ xác minh.
    </p>
    {status && <p role="status" className="rounded-md border border-outline bg-surface p-3">{status}</p>}
    {(ruleId || creating) && <button className={quietButton} onClick={() => {
      setRuleId(undefined); setCreating(false); setRevision((value) => value + 1);
    }}>Về danh sách</button>}
    {ruleId ? <OpenRule key={ruleId} id={ruleId} open={setRuleId} changed={changed} /> : creating ?
      <section className={card + " space-y-3"}>
        <h2 className="font-semibold">Tạo bản ghi tham chiếu</h2>
        <MutationForm submitLabel="Tạo bản ghi" execute={(form) => ({ path: adminPath, method: "POST", body: Object.fromEntries(form) })}
          saved={(result) => { setCreating(false); setRuleId(result.ruleId); changed("Đã tạo bản ghi chờ rà soát."); }}>
          <RuleEditor />
        </MutationForm>
      </section> :
      <section className={card + " space-y-3"} aria-label="Danh sách tham chiếu">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Bản ghi tham chiếu</h2>
          {list?.data?.canCreate && <button className={button} onClick={() => setCreating(true)}>Tạo bản ghi</button>}
        </div>
        {list?.data ? <>
          {list.data.data.length === 0 && <p className="text-sm text-muted">Chưa có bản ghi tham chiếu.</p>}
          <ul className="divide-y divide-outline">
            {list.data.data.map((row) => <li key={row.id} className="space-y-1 py-3 wrap-anywhere">
              <button className={link + " text-left font-semibold"} onClick={() => setRuleId(row.id)}>{row.current.title}</button>
              <p className="text-sm text-muted">{row.current.documentCode} · {row.archivedAt ? "Đã lưu trữ" : reviewLabel(row.current.review)}</p>
            </li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            {cursor && <button className={quietButton} onClick={() => setCursors(cursors.slice(0, -1))}>Trang trước</button>}
            {nextCursor && <button className={quietButton} onClick={() => setCursors([...cursors, nextCursor])}>Trang sau</button>}
          </div>
        </> : <LoadProblem error={list?.error} retry={() => setRevision(revision + 1)} />}
      </section>}
  </div>;
}
