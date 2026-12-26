import { getProjectProfile } from "@/shared/project-profile";
import { EventDetailView } from "@/components/intake/event-detail";

export const metadata = { title: "Chi tiết bản ghi" };

export default async function CameraEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EventDetailView id={encodeURIComponent(id)} v2={getProjectProfile() === "v2"} />;
}
