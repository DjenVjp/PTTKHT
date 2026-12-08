"use client";

import Link from "next/link";

export default function CitizenError({ reset }: { reset: () => void }) {
  return <main className="mx-auto w-full max-w-5xl flex-1 space-y-3 px-4 py-8 sm:px-6">
    <h1 className="text-xl font-semibold">Chưa thể tải trang tra cứu</h1>
    <p role="alert">Vui lòng thử tải lại hoặc quay về trang tra cứu công khai.</p>
    <div className="flex flex-wrap gap-3">
      <button type="button" onClick={reset} className="min-h-11 rounded-md bg-action px-4 font-semibold text-white hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action">Tải lại</button>
      <Link href="/tra-cuu" className="inline-flex min-h-11 items-center rounded px-2 font-semibold text-action underline hover:bg-surface focus-visible:outline-2 focus-visible:outline-action">Về trang tra cứu</Link>
    </div>
  </main>;
}
