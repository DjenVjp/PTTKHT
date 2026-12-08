"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

const field = "mt-1 block min-h-11 w-full rounded-md border border-outline px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-action";

export function CitizenAuthForm({ register = false, registered = false }: { register?: boolean; registered?: boolean }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const failure = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (message) failure.current?.focus(); }, [message]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/v1/citizen/auth/" + (register ? "register" : "login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: fields.get("username"), password: fields.get("password") }),
      });
      if (response.ok) {
        window.location.replace(register ? "/nguoi-dan/dang-nhap?da-dang-ky=1" : "/nguoi-dan");
        return;
      }
      const body = await response.json();
      setMessage(register && response.status === 400 ? "Dùng tên giả lập bắt đầu bằng demo. và mật khẩu từ 12 ký tự." :
        body.error?.message ?? "Không thể gửi yêu cầu. Hãy thử lại.");
    } catch {
      setMessage("Không thể kết nối. Hãy kiểm tra kết nối và thử lại.");
    } finally {
      setPending(false);
    }
  }

  return <form method="post" onSubmit={submit} className="space-y-4 px-5 py-6 sm:px-7" aria-busy={pending}>
    {registered && <p role="status" className="rounded-md bg-canvas p-3 text-sm">Đã tạo tài khoản. Hãy đăng nhập.</p>}
    <div>
      <label htmlFor="username" className="text-sm font-semibold">Tên đăng nhập</label>
      {register && <p id="username-hint" className="text-sm text-muted">Bắt đầu bằng <span translate="no">demo.</span> và thêm ít nhất 3 ký tự.</p>}
      <input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
        aria-describedby={register ? "username-hint" : undefined} maxLength={register ? 53 : 64} required
        pattern={register ? "demo\\.[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,47}" : undefined} className={field} />
    </div>
    <div>
      <label htmlFor="password" className="text-sm font-semibold">Mật khẩu</label>
      {register && <p id="password-hint" className="text-sm text-muted">Dùng ít nhất 12 ký tự.</p>}
      <input id="password" name="password" type="password" autoComplete={register ? "new-password" : "current-password"}
        aria-describedby={register ? "password-hint" : undefined} minLength={register ? 12 : undefined}
        maxLength={register ? 128 : 512} required className={field} />
    </div>
    <p ref={failure} role="alert" tabIndex={-1} className={message ? "rounded-md border border-danger p-3 text-sm text-danger" : "sr-only"}>{message}</p>
    <button type="submit" disabled={pending} className="min-h-11 w-full touch-manipulation rounded-md bg-action px-4 font-semibold text-white hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-70">
      {pending ? register ? "Đang đăng ký…" : "Đang đăng nhập…" : register ? "Đăng ký tài khoản" : "Đăng nhập"}
    </button>
    <div className="flex flex-wrap gap-x-4">
      <Link href={register ? "/nguoi-dan/dang-nhap" : "/nguoi-dan/dang-ky"} className="inline-flex min-h-11 items-center rounded px-1 text-sm font-semibold text-action underline hover:bg-canvas focus-visible:outline-2 focus-visible:outline-action">
        {register ? "Đăng nhập" : "Đăng ký tài khoản"}
      </Link>
      <Link href="/" className="inline-flex min-h-11 items-center rounded px-1 text-sm font-semibold text-action underline hover:bg-canvas focus-visible:outline-2 focus-visible:outline-action">Về trang chủ</Link>
    </div>
  </form>;
}
