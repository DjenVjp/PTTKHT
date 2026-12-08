import { CaseDetailView } from "@/components/cases/case-detail";
import { getProjectProfile } from "@/shared/project-profile";
import { requireCaseSession } from "../session";

export const metadata = { title: "Chi tiết hồ sơ" };

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireCaseSession("/quan-ly/ho-so/" + encodeURIComponent(id));
  const profile = getProjectProfile();
  return <CaseDetailView id={encodeURIComponent(id)} v2={profile === "v2"} demoPublications={profile === "8d2-demo" || profile === "final-demo"} />;
}
