import type { Metadata } from "next";
import { PublicLookupView } from "@/components/v2/public-lookup-page";
import { getProjectProfile } from "@/shared/project-profile";

export const metadata: Metadata = {
  title: "Tra cứu phương tiện vi phạm giao thông",
  robots: { index: false, follow: false },
};

export default function PublicLookupPage() {
  if (getProjectProfile() === "v2") {
    return <PublicLookupView />;
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
      <section className="rounded-lg border border-outline bg-surface p-5 sm:p-6">
        <h1 className="text-2xl font-semibold">Tra cứu công khai</h1>
        <p className="mt-3 text-muted">Tra cứu công khai hiện chưa được mở.</p>
      </section>
    </main>
  );
}
