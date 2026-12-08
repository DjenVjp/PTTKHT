import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getProjectProfile } from "@/shared/project-profile";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { getAuthService } from "@/modules/auth/runtime";
import { sessionCookie } from "@/modules/auth/session-token";
import { serializeSearchParams, type PageSearchParams } from "@/shared/search-params";

export const metadata: Metadata = { title: "Tổng quan | Quản lý hồ sơ phạt nguội" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<PageSearchParams> }) {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token || !await getAuthService().authenticate(token)) redirect("/login");
  return <DashboardView query={serializeSearchParams(await searchParams)}
    mode={getProjectProfile() === "v2" ? "overview" : undefined} />;
}
