import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthService } from "@/modules/auth/runtime";
import { sessionCookie } from "@/modules/auth/session-token";

export default async function IntakeLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token || !await getAuthService().authenticate(token)) redirect("/login");
  return children;
}
