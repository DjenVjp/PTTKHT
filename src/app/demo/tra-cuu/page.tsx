import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DemoLookupForm } from "@/components/publications/demo-lookup-form";
import { sessionCookie } from "@/modules/auth/session-token";
import { demoLookupPath, withDemoLookupSession } from "@/modules/publications/demo-lookup";

export const metadata: Metadata = { title: "Tra cứu phạt nguội", robots: { index: false, follow: false } };

export default async function DemoLookupPage() {
  const host = (await headers()).get("host");
  const token = (await cookies()).get(sessionCookie)?.value;
  const result = await withDemoLookupSession(host, token, async () => undefined);
  if (result.kind === "unavailable") notFound();
  if (result.kind === "unauthenticated") redirect("/login?returnTo=" + encodeURIComponent(demoLookupPath));

  return <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
    <header className="mb-5">
      <Link className="mb-3 inline-block text-sm text-action underline underline-offset-2" href="/quan-ly">Khu vực nội bộ</Link>
      <h1 className="text-2xl font-semibold sm:text-3xl">Tra cứu phạt nguội</h1>
    </header>
    <DemoLookupForm />
  </main>;
}
