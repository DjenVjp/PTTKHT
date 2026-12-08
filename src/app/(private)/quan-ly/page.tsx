import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/auth/logout-button";
import { viewAccount } from "@/modules/auth/repository";
import { getAuthService } from "@/modules/auth/runtime";
import { sessionCookie } from "@/modules/auth/session-token";
import { catalogAccess } from "@/modules/legal/access";
import { getProjectProfile } from "@/shared/project-profile";
import { getProjectDatabase } from "@/shared/db/client";
import { demoLookupConfigured, demoLookupPath, demoLookupTargetMatches } from "@/modules/publications/demo-lookup";

export const metadata: Metadata = { title: "Khu vực nội bộ | Quản lý hồ sơ phạt nguội" };

const roleLabels = {
  INTAKE: "Cán bộ tiếp nhận",
  VERIFIER: "Cán bộ xác minh",
  PROCESSOR: "Cán bộ xử lý hồ sơ",
  APPROVER: "Người duyệt",
  ADMIN: "Quản trị hệ thống",
};

export default async function InternalPage() {
  if (getProjectProfile() === "v2") redirect("/quan-ly/tong-quan");
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token) redirect("/login");
  const session = await getAuthService().authenticate(token);
  if (!session) redirect("/login");
  const account = viewAccount(session.user);
  const legalAccess = await catalogAccess(getProjectDatabase(), session);
  const lookup = demoLookupConfigured((await headers()).get("host")) && await demoLookupTargetMatches(getProjectDatabase());

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
      <section className="rounded-lg border border-outline bg-surface p-5 sm:p-7">
        <div className="flex flex-col items-start justify-between gap-4 border-b border-outline pb-5 sm:flex-row">
          <h1 className="text-2xl font-semibold">Khu vực nội bộ</h1>
          <LogoutButton />
        </div>
        <dl className="mt-5 grid gap-5 sm:grid-cols-3">
          <div>
            <dt className="text-sm font-semibold text-muted">Tài khoản</dt>
            <dd className="mt-1 wrap-anywhere">{account.displayName}</dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-muted">Đơn vị</dt>
            <dd className="mt-1">{account.orgUnit.name}</dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-muted">Vai trò hiện tại</dt>
            <dd className="mt-1">{roleLabels[account.activeRole]}</dd>
          </div>
        </dl>
        <nav aria-label="Điều hướng nội bộ" className="mt-5 flex flex-wrap gap-4 border-t border-outline pt-4 text-sm font-semibold text-action">
          {session.user.roleAssignments.some(({ roleCode }) => roleCode !== "ADMIN") && <>
            <Link className="underline underline-offset-2" href="/quan-ly/tong-quan">Tổng quan</Link>
            <Link className="underline underline-offset-2" href="/quan-ly/du-lieu-vi-pham">Bản ghi camera</Link>
            <Link className="underline underline-offset-2" href="/quan-ly/ho-so">Hồ sơ phạt nguội</Link>
            {session.user.roleAssignments.some(({ roleCode }) => roleCode === "VERIFIER") &&
              <Link className="underline underline-offset-2" href="/quan-ly/xac-minh">Xác minh sự kiện</Link>}
          </>}
          {account.roles.includes("ADMIN") &&
            <Link className="underline underline-offset-2" href="/quan-ly/quan-tri">Quản trị</Link>}
          {(legalAccess.admin || legalAccess.review || legalAccess.verifyDemo) &&
            <Link className="underline underline-offset-2" href="/quan-ly/danh-muc-phap-ly">Danh mục tham chiếu pháp lý</Link>}
          {lookup && <Link className="underline underline-offset-2" href={demoLookupPath}>Tra cứu mô phỏng</Link>}
        </nav>
      </section>
    </main>
  );
}
