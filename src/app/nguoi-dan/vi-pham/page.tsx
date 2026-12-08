import { notFound, redirect } from "next/navigation";
import { getProjectProfile } from "@/shared/project-profile";

export default function Page() {
  if (getProjectProfile() !== "v2") notFound();
  redirect("/tra-cuu");
}
