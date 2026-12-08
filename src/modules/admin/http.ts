import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { getProjectDatabase } from "../../shared/db/client";
import { mutationOrigin } from "../auth/request";
import type { RunAuthTransaction } from "../auth/repository";
import { getAuthService } from "../auth/runtime";
import type { AuthService } from "../auth/service";
import { sessionCookie } from "../auth/session-token";
import { idSchema } from "../intake/contract";
import { IntakeError } from "../intake/errors";
import { json, parse, readJson } from "../intake/http";
import type { IntakeActor } from "../intake/repository";
import { auditPageInput, changeAccountInput, changeUnitInput, createAccountInput, unitInput } from "./contract";
import { createAdminService } from "./service";

type Context = { params: Promise<{ id: string }> };
type Admin = ReturnType<typeof createAdminService>;

export function createAdminHandlers(deps: () => { auth: AuthService; atomic: RunAuthTransaction }) {
  function handle<Args extends [] | [Context]>(action: (
    request: NextRequest, service: Admin, actor: IntakeActor, requestId: string, ...args: Args
  ) => Promise<Response>) {
    return async (request: NextRequest, ...args: Args) => {
      const requestId = randomUUID();
      try {
        const { auth, atomic } = deps();
        const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
        if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        if (request.method !== "GET" && !mutationOrigin(request)) {
          throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
        }
        return await action(request, createAdminService(atomic), actor, requestId, ...args);
      } catch (error) {
        if (error instanceof IntakeError) return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
        console.error("Admin request failed", { requestId, code: "INTERNAL_ERROR" });
        return json({ error: { code: "INTERNAL_ERROR", message: "Không thể xử lý yêu cầu quản trị.", requestId } }, 500);
      }
    };
  }

  const unit = (request: NextRequest) => parse(unitInput, Object.fromEntries(request.nextUrl.searchParams)).orgUnitId;
  return {
    createAccount: handle<[]>(async (request, service, actor, requestId) =>
      json({ data: await service.createAccount(actor, parse(createAccountInput, await readJson(request)), requestId) }, 201)),
    changeAccount: handle<[Context]>(async (request, service, actor, requestId, context) => {
      const id = parse(idSchema, (await context.params).id);
      return json({ data: await service.changeAccount(actor, id, parse(changeAccountInput, await readJson(request)), requestId) });
    }),
    readUnit: handle<[]>(async (request, service, actor) => json({ data: await service.readUnit(actor, unit(request)) })),
    changeUnit: handle<[]>(async (request, service, actor, requestId) => json({
      data: await service.changeUnit(actor, unit(request), parse(changeUnitInput, await readJson(request)), requestId),
    })),
    listAudit: handle<[]>(async (request, service, actor) =>
      json(await service.listAudit(actor, parse(auditPageInput, Object.fromEntries(request.nextUrl.searchParams))))),
  };
}

export const adminHandlers = createAdminHandlers(() => ({
  auth: getAuthService(), atomic: (work) => getProjectDatabase().$transaction(work),
}));
