import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicLookupView } from "@/components/v2/public-lookup-page";
import { v2Connection } from "@/modules/v2/scope";
import { getProjectDatabase } from "@/shared/db/client";
import { getProjectProfile } from "@/shared/project-profile";

export const metadata: Metadata = { title: "Tra cứu phương tiện vi phạm giao thông" };

export default async function CitizenLookupPage() {
  if (getProjectProfile() !== "v2" || !await v2Connection(getProjectDatabase())) notFound();
  return <PublicLookupView />;
}
