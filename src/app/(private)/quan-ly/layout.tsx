import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { V2Navigation } from "@/components/v2/navigation";
import { getAuthService } from "@/modules/auth/runtime";
import { sessionCookie } from "@/modules/auth/session-token";
import { getProjectProfile } from "@/shared/project-profile";

export default async function ManagementLayout({ children }: { children: ReactNode }) {
  if (getProjectProfile() !== "v2") return children;
  const session = await getAuthService().authenticate((await cookies()).get(sessionCookie)?.value);
  if (!session) redirect("/login");

  return <>
    <a href="#noi-dung" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2 focus:shadow focus:outline-2">
      Bỏ qua điều hướng
    </a>
    <V2Navigation name={session.user.displayNameMock} />
    <div id="noi-dung" tabIndex={-1} className="flex flex-1 flex-col">{children}</div>
  </>;
}
