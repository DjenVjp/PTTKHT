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
import { refused, type IntakeActor } from "../intake/repository";
import { draftHistoryInput } from "./contract";
import {
  createDecisionDraftInput, decisionDraftVersionInput, decisionListInput,
  editDecisionDraftInput, withdrawDecisionDraftInput,
} from "./decision-draft-contract";
import { listDecisionDrafts, readDecisionDraft } from "./decision-draft-queries";
import { createDecisionDraftService } from "./decision-draft-service";

type Context = { params: Promise<{ id: string }> };
type Services = { db: AuthDb; actor: IntakeActor; atomic: RunAuthTransaction; id: string; requestId: string };
const idempotencyKey = (request: Request) => parse(caseIdInput, request.headers.get("idempotency-key")).toLowerCase();

export function createDecisionDraftHandlers(deps: () => { auth: AuthService; db: AuthDb; atomic: RunAuthTransaction }) {
  function handle(action: (request: NextRequest, services: Services) => Promise<Response>) {
    return async (request: NextRequest, context: Context) => {
      const requestId = randomUUID();
      try {
        const { auth, db, atomic } = deps();
        const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
        if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        if (request.method !== "GET") {
          if (!mutationOrigin(request)) throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
          if (!actor.user.roleAssignments.some(({ roleCode }) => roleCode === "PROCESSOR")) throw refused();
        }
        const id = parse(caseIdInput, (await context.params).id).toLowerCase();
        return await action(request, { actor, db, atomic, id, requestId });
      } catch (error) {
        if (error instanceof IntakeError) return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
        console.error("Decision draft request failed", { requestId, code: "INTERNAL_ERROR" });
        return json({ error: { code: "INTERNAL_ERROR", message: "Có lỗi khi xử lý nháp quyết định.", requestId } }, 500);
      }
    };
  }

  return {
    list: handle(async (request, { db, actor, id }) => {
      const { page, sourcesPage } = parse(decisionListInput, Object.fromEntries(request.nextUrl.searchParams));
      return json(await listDecisionDrafts(db, actor, id, page, sourcesPage));
    }),
    read: handle(async (request, { db, actor, id }) => {
      const { before } = parse(draftHistoryInput, Object.fromEntries(request.nextUrl.searchParams));
      return json(await readDecisionDraft(db, actor, id, before));
    }),
    create: handle(async (request, { atomic, actor, id, requestId }) => {
      const input = parse(createDecisionDraftInput, await readJson(request));
      const data = await createDecisionDraftService(atomic).write(actor, id,
        { ...input, command: "CREATE_DECISION_DRAFT" }, idempotencyKey(request), requestId);
      return json({ data }, data.replayed ? 200 : 201);
    }),
    edit: handle(async (request, { atomic, actor, id, requestId }) => {
      const input = parse(editDecisionDraftInput, await readJson(request));
      return json({ data: await createDecisionDraftService(atomic).write(actor, id,
        { ...input, command: "EDIT_DECISION_DRAFT" }, idempotencyKey(request), requestId) });
    }),
    submit: handle(async (request, { atomic, actor, id, requestId }) => {
      const input = parse(decisionDraftVersionInput, await readJson(request));
      return json({ data: await createDecisionDraftService(atomic).write(actor, id,
        { ...input, command: "SUBMIT_DECISION_DRAFT" }, idempotencyKey(request), requestId) });
    }),
    withdraw: handle(async (request, { atomic, actor, id, requestId }) => {
      const input = parse(withdrawDecisionDraftInput, await readJson(request));
      return json({ data: await createDecisionDraftService(atomic).write(actor, id,
        { ...input, command: "WITHDRAW_DECISION_DRAFT" }, idempotencyKey(request), requestId) });
    }),
  };
}

export const decisionDraftHandlers = createDecisionDraftHandlers(() => {
  const db = getProjectDatabase();
  return { db, auth: getAuthService(), atomic: (work) => db.$transaction(work) };
});
