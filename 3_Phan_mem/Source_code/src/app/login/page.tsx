import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { caseReturnTo } from "@/modules/auth/return-to";
import { getAuthService } from "@/modules/auth/runtime";
import { sessionCookie } from "@/modules/auth/session-token";
import { demoLookupConfigured, demoLookupPath } from "@/modules/publications/demo-lookup";
import { getProjectProfile } from "@/shared/project-profile";

export const metadata: Metadata = { title: "Đăng nhập cán bộ" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  const v2 = getProjectProfile() === "v2";
  const returnTo = (await searchParams).returnTo;
  const destination = returnTo === demoLookupPath && demoLookupConfigured((await headers()).get("host"))
    ? demoLookupPath : caseReturnTo(returnTo) ?? "/quan-ly";
  const token = (await cookies()).get(sessionCookie)?.value;
  if (token && await getAuthService().authenticate(token)) redirect(destination);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-4 py-8 sm:px-6 sm:py-12">
      <section className="mx-auto w-full max-w-md overflow-hidden rounded-lg border border-outline bg-surface">
        <div className="border-b border-outline px-5 py-5 sm:px-7">
          <h1 className="text-balance text-2xl font-semibold">{v2 ? "Đăng nhập cán bộ" : "Đăng nhập nội bộ"}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            {v2 ? "Dùng tài khoản được cấp để xử lý hồ sơ." : "Dùng tài khoản do quản trị viên cấp."}
          </p>
        </div>
        <LoginForm destination={destination} v2={v2} />
      </section>
    </main>
  );
}
