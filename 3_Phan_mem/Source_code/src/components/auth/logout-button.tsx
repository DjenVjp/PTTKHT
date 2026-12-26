"use client";

import { useState } from "react";

export function LogoutButton({ citizen = false }: { citizen?: boolean }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function logout() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(citizen ? "/api/v1/citizen/auth/logout" : "/api/v1/auth/logout", { method: "POST" });
      if (response.ok || response.status === 401) {
        window.location.replace(citizen ? "/nguoi-dan/dang-nhap" : "/login");
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={logout} disabled={pending}
        className="min-h-11 rounded-md border border-action px-4 font-semibold text-action hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-70">
        {pending ? "Đang đăng xuất…" : "Đăng xuất"}
      </button>
      {failed && <p role="alert" className="mt-2 text-sm text-danger">Chưa thể đăng xuất. Vui lòng thử lại.</p>}
    </div>
  );
}
