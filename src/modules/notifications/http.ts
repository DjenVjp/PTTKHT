import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { getProjectDatabase } from "../../shared/db/client";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { mutationOrigin } from "../auth/request";
import { getAuthService } from "../auth/runtime";
import type { AuthService } from "../auth/service";
import { sessionCookie } from "../auth/session-token";
import { caseIdInput } from "../cases/contract";
import { IntakeError } from "../intake/errors";
import { json, parse, readJson } from "../intake/http";
import type { IntakeActor } from "../intake/repository";
import { dispatchInput, noticeActionInput, noticeDraftInput, returnNoticeInput } from "./contract";
import { listNotices } from "./queries";
import { createNoticeService } from "./service";

type Context = { params: Promise<{ id: string }> };
type Services = { actor: IntakeActor; db: AuthDb; notices: ReturnType<typeof createNoticeService>; requestId: string };
const key = (request: NextRequest) => parse(caseIdInput, request.headers.get("idempotency-key"));

export function createNoticeHandlers(deps: () => { db: AuthDb; auth: AuthService; atomic: RunAuthTransaction }) {
  function handle(action: (request: NextRequest, services: Services, id: string) => Promise<Response>) {
    return async (request: NextRequest, context: Context) => {
      const requestId = randomUUID();
      try {
        const { db, auth, atomic } = deps();
        const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
        if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        if (request.method !== "GET" && !mutationOrigin(request)) {
          throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
        }
        const id = parse(caseIdInput, (await context.params).id);
        return await action(request, { actor, db, notices: createNoticeService(atomic), requestId }, id);
      } catch (error) {
        if (error instanceof IntakeError) {
          return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
        }
        console.error("Notice request failed", { requestId, code: "INTERNAL_ERROR" });
        return json({ error: { code: "INTERNAL_ERROR", message: "Có lỗi khi xử lý thông báo.", requestId } }, 500);
      }
    };
  }
  return {
    list: handle(async (_request, { actor, db }, id) => json(await listNotices(db, actor, id))),
    create: handle(async (request, { actor, notices, requestId }, id) =>
      json({ data: await notices.create(actor, id, parse(noticeDraftInput, await readJson(request)), requestId) }, 201)),
    edit: handle(async (request, { actor, notices, requestId }, id) =>
      json({ data: await notices.command(actor, id, "EDIT_NOTICE", parse(noticeDraftInput, await readJson(request)), requestId) })),
    submit: handle(async (request, { actor, notices, requestId }, id) =>
      json({ data: await notices.command(actor, id, "SUBMIT_NOTICE", parse(noticeActionInput, await readJson(request)), requestId) })),
    approve: handle(async (request, { actor, notices, requestId }, id) =>
      json({ data: await notices.command(actor, id, "APPROVE_NOTICE", parse(noticeActionInput, await readJson(request)), requestId, key(request)) })),
    returnNotice: handle(async (request, { actor, notices, requestId }, id) =>
      json({ data: await notices.command(actor, id, "RETURN_NOTICE", parse(returnNoticeInput, await readJson(request)), requestId) })),
    issue: handle(async (request, { actor, notices, requestId }, id) =>
      json({ data: await notices.command(actor, id, "ISSUE_NOTICE", parse(noticeActionInput, await readJson(request)), requestId, key(request)) })),
    dispatch: handle(async (request, { actor, notices, requestId }, id) => {
      const data = await notices.command(actor, id, "RECORD_DISPATCH", parse(dispatchInput, await readJson(request)), requestId, key(request));
      return json({ data }, data.replayed ? 200 : 201);
    }),
  };
}

export const noticeHandlers = createNoticeHandlers(() => {
  const db = getProjectDatabase();
  return { auth: getAuthService(), db, atomic: (work) => db.$transaction(work) };
});
