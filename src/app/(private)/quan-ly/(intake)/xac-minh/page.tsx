import { EventList } from "@/components/intake/event-list";
import { serializeSearchParams, type PageSearchParams } from "@/shared/search-params";
import { getProjectProfile } from "@/shared/project-profile";

export const metadata = { title: "Xác minh sự kiện | Quản lý hồ sơ phạt nguội" };

export default async function VerificationPage({ searchParams }: { searchParams: Promise<PageSearchParams> }) {
  if (getProjectProfile() !== "v2") return <EventList verification />;
  const query = serializeSearchParams(await searchParams);
  return <EventList key={query} verification initialFilters={query} v2 />;
}
