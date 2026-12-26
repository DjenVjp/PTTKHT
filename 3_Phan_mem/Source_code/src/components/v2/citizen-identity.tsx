"use client";

import { useState } from "react";
import { citizenLink } from "./citizen-layout";

export function CitizenIdentity({ name, reference }: { name: string; reference: string }) {
  const [message, setMessage] = useState("");

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Đã sao chép " + label + ".");
    } catch {
      setMessage("Hãy chọn và sao chép trực tiếp " + label + " trên màn hình.");
    }
  }

  return <>
    <dl className="grid gap-3 sm:grid-cols-2">
      <div className="min-w-0">
        <dt className="text-sm text-muted">Họ và tên</dt>
        <dd className="flex flex-wrap items-center gap-x-2">
          <span className="wrap-anywhere font-semibold">{name}</span>
          <button type="button" className={citizenLink + " text-sm"} onClick={() => void copy("họ tên", name)}>Sao chép họ tên</button>
        </dd>
      </div>
      <div className="min-w-0">
        <dt className="text-sm text-muted">Mã đối chiếu</dt>
        <dd className="flex flex-wrap items-center gap-x-2">
          <span translate="no" className="wrap-anywhere font-semibold">{reference}</span>
          <button type="button" className={citizenLink + " text-sm"} onClick={() => void copy("mã đối chiếu", reference)}>Sao chép mã đối chiếu</button>
        </dd>
      </div>
    </dl>
    <p role="status" className={message ? "text-sm text-action" : "sr-only"}>{message}</p>
  </>;
}
