import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LegalCatalog } from "@/components/legal/catalog";
import { getAuthService } from "@/modules/auth/runtime";
import { sessionCookie } from "@/modules/auth/session-token";
import { catalogAccess } from "@/modules/legal/access";
import { getProjectDatabase } from "@/shared/db/client";

export const metadata: Metadata = { title: "Danh mục tham chiếu pháp lý | Quản lý hồ sơ phạt nguội" };

export default async function LegalCatalogPage() {
  const session = await getAuthService().authenticate((await cookies()).get(sessionCookie)?.value);
  if (!session) redirect("/login");
  const access = await catalogAccess(getProjectDatabase(), session);
  return <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-7 sm:px-6">
    <Link className="text-sm text-action underline underline-offset-2" href="/quan-ly">Khu vực nội bộ</Link>
    <h1 className="mb-4 mt-3 text-2xl font-semibold">Danh mục tham chiếu pháp lý</h1>
    {access.admin || access.review || access.verifyDemo ? <LegalCatalog /> :
      <p role="alert">Bạn không có quyền đọc danh mục của đơn vị này.</p>}
  </main>;
}
