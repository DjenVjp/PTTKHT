"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";

const primary = "inline-flex min-h-11 items-center rounded-md bg-action px-4 font-semibold text-white hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-70";
const secondary = "inline-flex min-h-11 items-center rounded-md px-3 font-semibold text-action underline hover:bg-canvas focus-visible:outline-2 focus-visible:outline-action disabled:opacity-70";

export function CitizenPayment({ caseId, version, decisionVersion, amount, allowed }: {
  caseId: string; version: number; decisionVersion?: number; amount?: string; allowed: boolean;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<{ body: string; key: string }>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [error, setError] = useState("");
  const [savedVersion, setSavedVersion] = useState<number>();
  const [stale, setStale] = useState(false);
  const [expired, setExpired] = useState(false);
  const saved = savedVersion === version;

  function refreshStatus() {
    refresh(() => router.refresh());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !allowed || saved || stale || !decisionVersion) return;
    const body = JSON.stringify({ expectedVersion: version, expectedDecisionVersion: decisionVersion });
    if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() };
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/citizen/cases/" + caseId + "/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": retry.current.key },
        body,
      });
      if (response.ok) {
        setSavedVersion(version);
        dialog.current?.close();
        refreshButton.current?.focus();
        refreshStatus();
        return;
      }
      if (response.status === 401) {
        setExpired(true);
        setStale(true);
        setError("Phiên người dân đã hết hạn. Hãy đăng nhập lại.");
      } else if (response.status === 409 || response.status === 422) {
        setStale(true);
        setError("Chưa thể gửi giao dịch. Hãy tải lại điều kiện nộp phạt trước khi thử lại.");
      } else {
        const result = await response.json();
        setError(result.error?.message ?? "Chưa thể gửi giao dịch. Hãy thử lại.");
      }
    } catch {
      setError("Không thể kết nối. Hãy thử gửi lại hoặc cập nhật trạng thái hồ sơ.");
    } finally {
      setSending(false);
    }
  }

  return <>
    <div className="flex flex-wrap gap-2" aria-busy={refreshing}>
      {allowed && !saved && <button type="button" disabled={refreshing} className={primary} onClick={() => {
        setError("");
        setStale(false);
        setExpired(false);
        dialog.current?.showModal();
      }}>Nộp phạt mô phỏng</button>}
      <button ref={refreshButton} type="button" aria-disabled={refreshing} className={secondary} onClick={() => { if (!refreshing) refreshStatus(); }}>
        {refreshing ? "Đang cập nhật…" : "Cập nhật trạng thái"}
      </button>
    </div>
    {saved && <p role="status" className="font-semibold text-action">Đã gửi giao dịch mô phỏng cho cán bộ xác nhận.</p>}
    <dialog ref={dialog} aria-labelledby={title} onCancel={(event) => { if (sending) event.preventDefault(); }}
      className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-lg border border-outline bg-surface p-5 text-ink backdrop:bg-black/45">
      <h3 id={title} className="text-balance text-lg font-semibold">Xác nhận nộp phạt mô phỏng</h3>
      <form onSubmit={submit} className="mt-3 space-y-3 text-sm" aria-busy={sending}>
        <p>Số tiền theo quyết định đã giao <strong className="tabular-nums">{amount}</strong>.</p>
        <p>Giao dịch sẽ chờ cán bộ xác nhận. Hệ thống không thu tiền thật.</p>
        <p className="text-danger" role="alert">{error}</p>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={sending || stale} type="submit">{sending ? "Đang gửi…" : "Gửi giao dịch mô phỏng"}</button>
          {expired ? <Link href="/nguoi-dan/dang-nhap" className={secondary}>Đăng nhập lại</Link> : stale &&
            <button type="button" className={secondary} onClick={() => {
              dialog.current?.close();
              refreshButton.current?.focus();
              refreshStatus();
            }}>Tải lại điều kiện nộp phạt</button>}
          <button className={secondary} disabled={sending} type="button" onClick={() => dialog.current?.close()}>Quay lại</button>
        </div>
      </form>
    </dialog>
  </>;
}
