import { CaseListView } from "@/components/cases/case-list";
import { getProjectProfile } from "@/shared/project-profile";
import { requireCaseSession } from "./session";

export const metadata = { title: "Hồ sơ phạt nguội | Quản lý hồ sơ phạt nguội" };

export default async function CasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = new URLSearchParams();
  for (const [key, values] of Object.entries(await searchParams)) {
    for (const value of Array.isArray(values) ? values : [values]) {
      if (value !== undefined) query.append(key, value);
    }
  }
  await requireCaseSession("/quan-ly/ho-so" + (query.size ? "?" + query : ""));
  return <CaseListView query={query.toString()} v2={getProjectProfile() === "v2"} />;
}
