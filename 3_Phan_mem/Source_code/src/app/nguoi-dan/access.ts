import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { citizenCookie, getCitizenAuth } from "@/modules/v2/account";
import { v2Connection } from "@/modules/v2/scope";
import { getProjectDatabase } from "@/shared/db/client";
import { getProjectProfile } from "@/shared/project-profile";

export async function citizenPortalSession() {
  if (getProjectProfile() !== "v2") notFound();
  const db = getProjectDatabase();
  if (!await v2Connection(db)) notFound();
  const token = (await cookies()).get(citizenCookie)?.value;
  return { db, actor: token ? await getCitizenAuth().authenticate(token) : null };
}

export async function requireCitizenPortal() {
  const { db, actor } = await citizenPortalSession();
  if (!actor) redirect("/nguoi-dan/dang-nhap");
  return { db, actor };
}
