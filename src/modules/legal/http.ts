import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { getProjectDatabase } from "../../shared/db/client";
import { mutationOrigin } from "../auth/request";
import type { RunAuthTransaction } from "../auth/repository";
import { getAuthService } from "../auth/runtime";
import type { AuthService } from "../auth/service";
import { sessionCookie } from "../auth/session-token";
import { IntakeError } from "../intake/errors";
import { json, parse, readJson } from "../intake/http";
import type { IntakeActor } from "../intake/repository";
import { archiveRuleInput, createRuleInput, editRuleInput, legalId, reviewRuleInput, ruleHistoryInput, rulePageInput, verifyDemoRuleInput } from "./contract";
import { verifyDemoRule } from "./demo-verification";
import { listLegalRules, readLegalRule } from "./queries";
import { createLegalService } from "./service";

type Context = { params: Promise<{ id: string }> };
type RequestServices = { request: NextRequest; actor: IntakeActor; atomic: RunAuthTransaction; requestId: string };

export function createLegalHandlers(deps: () => { auth: AuthService; atomic: RunAuthTransaction }) {
  function handle<Args extends [] | [Context]>(action: (services: RequestServices, ...args: Args) => Promise<Response>) {
    return async (request: NextRequest, ...args: Args) => {
      const requestId = randomUUID();
      try {
        const { auth, atomic } = deps();
        const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
        if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        if (request.method !== "GET" && !mutationOrigin(request)) {
          throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
        }
        return await action({ request, actor, atomic, requestId }, ...args);
      } catch (error) {
        if (error instanceof IntakeError) return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
        console.error("Legal catalog request failed", { requestId, code: "INTERNAL_ERROR" });
        return json({ error: { code: "INTERNAL_ERROR", message: "Không thể xử lý yêu cầu danh mục pháp lý.", requestId } }, 500);
      }
    };
  }

  const key = (request: Request) => parse(legalId, request.headers.get("idempotency-key"));
  const target = async (context: Context) => parse(legalId, (await context.params).id);
  return {
    list: handle<[]>(async ({ request, actor, atomic }) => {
      const page = parse(rulePageInput, Object.fromEntries(request.nextUrl.searchParams));
      return json(await listLegalRules(atomic, actor, page));
    }),
    read: handle<[Context]>(async ({ request, actor, atomic }, context) => {
      const { before } = parse(ruleHistoryInput, Object.fromEntries(request.nextUrl.searchParams));
      return json(await readLegalRule(atomic, actor, await target(context), before));
    }),
    create: handle<[]>(async ({ request, actor, atomic, requestId }) => {
      const fields = parse(createRuleInput, await readJson(request));
      const data = await createLegalService(atomic).write(actor, null, { kind: "CREATE", fields }, key(request), requestId);
      return json({ data }, data.replayed ? 200 : 201);
    }),
    edit: handle<[Context]>(async ({ request, actor, atomic, requestId }, context) => {
      const fields = parse(editRuleInput, await readJson(request));
      const data = await createLegalService(atomic).write(actor, await target(context), { kind: "EDIT", fields }, key(request), requestId);
      return json({ data });
    }),
    review: handle<[Context]>(async ({ request, actor, atomic, requestId }, context) => {
      const fields = parse(reviewRuleInput, await readJson(request));
      const data = await createLegalService(atomic).write(actor, await target(context), { kind: "REVIEW", fields }, key(request), requestId);
      return json({ data });
    }),
    verify: handle<[Context]>(async ({ request, actor, atomic, requestId }, context) => {
      const fields = parse(verifyDemoRuleInput, await readJson(request));
      return json({ data: await verifyDemoRule(atomic, actor, await target(context), fields, key(request), requestId) });
    }),
    archive: handle<[Context]>(async ({ request, actor, atomic, requestId }, context) => {
      const fields = parse(archiveRuleInput, await readJson(request));
      const data = await createLegalService(atomic).write(actor, await target(context), { kind: "ARCHIVE", fields }, key(request), requestId);
      return json({ data });
    }),
  };
}

export const legalHandlers = createLegalHandlers(() => ({
  auth: getAuthService(), atomic: (work) => getProjectDatabase().$transaction(work),
}));
