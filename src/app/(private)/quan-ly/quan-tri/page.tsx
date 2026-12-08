import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminWorkspace } from "@/components/admin/workspace";
import { getAuthService } from "@/modules/auth/runtime";
import { sessionCookie } from "@/modules/auth/session-token";

export const metadata: Metadata = { title: "Quản trị | Quản lý hồ sơ phạt nguội" };

export default async function AdminPage() {
  const session = await getAuthService().authenticate((await cookies()).get(sessionCookie)?.value);
  if (!session) redirect("/login");
  const allowed = session.user.roleAssignments.some(({ roleCode, orgUnitId }) =>
    roleCode === "ADMIN" && orgUnitId === session.user.orgUnit.id);
  return <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-6">
    <Link className="text-sm text-action underline underline-offset-2" href="/quan-ly">Khu vực nội bộ</Link>
    <h1 className="mb-4 mt-3 text-2xl font-semibold">Quản trị</h1>
    {allowed ? <AdminWorkspace /> : <p role="alert">Bạn không có quyền quản trị đơn vị này.</p>}
  </main>;
}
