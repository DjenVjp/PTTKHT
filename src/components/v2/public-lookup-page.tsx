import Link from "next/link";
import { CitizenLookup } from "./citizen-lookup";

export function PublicLookupView() {
  return (
    <>
      <a
        href="#noi-dung"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2 focus:shadow focus:outline-2"
      >
        Bỏ qua điều hướng
      </a>
      <main id="noi-dung" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-9">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline pb-4">
          <div className="min-w-0 space-y-1.5">
            <h1 className="text-balance text-2xl font-semibold text-ink sm:text-3xl">
              Tra cứu phương tiện vi phạm giao thông
            </h1>
            <p className="text-sm text-muted sm:text-base">
              Chọn loại phương tiện và nhập biển kiểm soát để kiểm tra thông tin vi phạm qua hình ảnh.
            </p>
          </div>
          <Link
            href="/login"
            className="inline-flex min-h-11 shrink-0 touch-manipulation items-center rounded-md border border-outline bg-surface px-4 text-sm font-semibold text-ink hover:border-action hover:text-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Đăng nhập cán bộ
          </Link>
        </div>
        <CitizenLookup />
      </main>
    </>
  );
}
