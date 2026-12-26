import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { getProjectDatabase } from "../../shared/db/client";
import type { AuthDb } from "../auth/repository";
import { getAuthService } from "../auth/runtime";
import type { AuthService } from "../auth/service";
import { sessionCookie } from "../auth/session-token";
import { IntakeError } from "../intake/errors";
import { json, parse } from "../intake/http";
import { dashboardFilter } from "./contract";
import { dashboardSummary } from "./service";

export function createDashboardHandler(deps: () => { auth: Pick<AuthService, "authenticate">; db: AuthDb }) {
  return async (request: NextRequest) => {
    const requestId = randomUUID();
    try {
      const { auth, db } = deps();
      const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
      if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
      const query = request.nextUrl.searchParams;
      if (new Set(query.keys()).size !== query.size) {
        throw new IntakeError("INVALID_INPUT", "Mỗi bộ lọc chỉ nhận một giá trị.");
      }
      return json({ data: await dashboardSummary(db, actor, parse(dashboardFilter, Object.fromEntries(query))) });
    } catch (error) {
      if (error instanceof IntakeError) return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
      console.error("Dashboard request failed", { requestId, code: "INTERNAL_ERROR" });
      return json({ error: { code: "INTERNAL_ERROR", message: "Không tải được tổng quan. Vui lòng thử lại.", requestId } }, 500);
    }
  };
}

export const dashboardHandler = createDashboardHandler(() => ({ auth: getAuthService(), db: getProjectDatabase() }));
