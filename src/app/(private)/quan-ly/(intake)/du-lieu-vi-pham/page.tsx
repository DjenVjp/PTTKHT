import { getProjectProfile } from "@/shared/project-profile";
import { EventList } from "@/components/intake/event-list";
import { serializeSearchParams, type PageSearchParams } from "@/shared/search-params";

export const metadata = { title: "Tiếp nhận dữ liệu vi phạm | Quản lý hồ sơ phạt nguội" };

export default async function CameraEventsPage({ searchParams }: { searchParams: Promise<PageSearchParams> }) {
  const query = serializeSearchParams(await searchParams);
  return <EventList key={query} initialFilters={query} v2={getProjectProfile() === "v2"} />;
}
