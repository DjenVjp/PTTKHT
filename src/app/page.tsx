import type { Metadata } from "next";
import Link from "next/link";
import { PublicLookupView } from "@/components/v2/public-lookup-page";
import { getProjectProfile } from "@/shared/project-profile";

export const metadata: Metadata = {
  title: "Tra cứu phương tiện vi phạm giao thông",
};

export default function HomePage() {
  if (getProjectProfile() === "v2") {
    return <PublicLookupView />;
  }

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
      <section className="rounded-lg border border-outline bg-surface p-6">
        <h1 className="text-2xl font-semibold">Quản lý hồ sơ</h1>
        <p className="mt-2 text-muted">Đăng nhập để xem và xử lý hồ sơ.</p>
        <Link href="/login" className="mt-5 inline-flex min-h-11 items-center rounded-md bg-action px-4 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action">
          Đăng nhập nội bộ
        </Link>
      </section>
    </main>
  );
}
