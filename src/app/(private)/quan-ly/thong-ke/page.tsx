import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { getProjectProfile } from "@/shared/project-profile";
import { serializeSearchParams, type PageSearchParams } from "@/shared/search-params";

export const metadata: Metadata = { title: "Thống kê | Quản lý hồ sơ phạt nguội" };

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<PageSearchParams> }) {
  if (getProjectProfile() !== "v2") notFound();
  return <DashboardView query={serializeSearchParams(await searchParams)} mode="statistics" />;
}
