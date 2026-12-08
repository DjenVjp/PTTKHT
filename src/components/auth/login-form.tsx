"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

const fieldClass = "mt-1 block min-h-11 w-full rounded-md border border-outline px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-action";

export function LoginForm({ destination = "/quan-ly", v2 = false }: {
  destination?: string; v2?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setMessage("");
    setPending(true);
    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: fields.get("username"), password: fields.get("password") }),
      });
      if (response.ok) {
        form.reset();
        window.location.assign(destination);
        return;
      }
      const body = await response.json();
      setMessage(body.error?.message ?? "Không thể đăng nhập lúc này. Vui lòng thử lại.");
    } catch {
      setMessage("Không thể kết nối với hệ thống. Vui lòng thử lại.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form method="post" onSubmit={submit} className="space-y-4 px-5 py-6 sm:px-7" aria-busy={pending}>
      <div>
        <label htmlFor="username" className="text-sm font-semibold">Tên đăng nhập</label>
        <input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
          placeholder="Nhập tên đăng nhập"
          maxLength={64} required className={fieldClass} />
      </div>
      <div>
        <label htmlFor="password" className="text-sm font-semibold">Mật khẩu</label>
        <input id="password" name="password" type="password" autoComplete="current-password"
          placeholder="Nhập mật khẩu"
          maxLength={512} required className={fieldClass} />
      </div>
      {message && <p role="alert" className="rounded-md border border-danger bg-[#fff0ef] px-3 py-2 text-sm text-danger">{message}</p>}
      <button type="submit" disabled={pending}
        className="min-h-11 w-full rounded-md bg-action px-4 font-semibold text-white hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-70">
        {pending ? "Đang đăng nhập…" : "Đăng nhập"}
      </button>
      <Link href="/" className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-action underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action">
        {v2 ? "Về trang tra cứu công khai" : "Về trang chủ"}
      </Link>
    </form>
  );
}
