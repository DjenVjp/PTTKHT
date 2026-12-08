"use client";

import { useState, type FormEvent } from "react";
import type { readCitizenLink } from "../../modules/v2/citizen";
import { button, card, errorMessage, intakeApi, jsonRequest, link, useIntake } from "../intake/client";

type View = Awaited<ReturnType<typeof readCitizenLink>>;

export function CitizenLink({ caseId, caseVersion, onLinked }: { caseId: string; caseVersion: number; onLinked: () => void }) {
  const path = "/cases/" + caseId + "/citizen-link";
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const result = useIntake<{ data: View }>(path, caseVersion + refresh);
  const view = result?.data?.data;
  const retry = () => { setMessage(""); setRefresh((value) => value + 1); };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view?.reference || view.blocked || pending) return;
    const { reference } = view;
    setPending(true);
    setMessage("");
    try {
      await intakeApi(path, jsonRequest("POST", { expectedVersion: view.expectedVersion, reference }));
      setRefresh((value) => value + 1);
      onLinked();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return <section className={card + " space-y-3"} aria-labelledby="citizen-link-heading">
    <h3 id="citizen-link-heading" className="text-balance font-semibold">Liên kết người điều khiển</h3>
    {!result && <p role="status">Đang tải thông tin liên kết…</p>}
    {result?.error && <p role="alert" className="text-danger">{result.error}</p>}
    {(result?.error || message) && <button type="button" className={link} onClick={retry}>Tải lại thông tin</button>}
    {view?.link && <p role="status" className="wrap-anywhere">Đã liên kết {view.link.citizen.displayNameMock}</p>}
    {view?.blocked && <p className="text-sm text-muted">{view.blocked}</p>}
    {view && !view.link && !view.blocked && <form key={view.expectedVersion} autoComplete="off" onSubmit={submit}
      aria-busy={pending} className="space-y-3">
      <p className="text-sm">Người điều khiển trên biên bản <strong className="wrap-anywhere">{view.name}</strong>.</p>
      {message && <p id="citizen-link-error" role="alert" className="text-danger">{message}</p>}
      <button type="submit" className={button} disabled={pending}>{pending ? "Đang liên kết…" : "Xác nhận liên kết"}</button>
    </form>}
  </section>;
}
