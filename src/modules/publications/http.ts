import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { getProjectDatabase } from "../../shared/db/client";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { mutationOrigin } from "../auth/request";
import { getAuthService } from "../auth/runtime";
import type { AuthService } from "../auth/service";
import { sessionCookie } from "../auth/session-token";
import { caseIdInput } from "../cases/contract";
import { versionInput } from "../intake/contract";
import { IntakeError } from "../intake/errors";
import { json, parse, readJson } from "../intake/http";
import type { IntakeActor } from "../intake/repository";
import { draftInput, historyPageInput } from "./contract";
import { createPublicationService, listPublication } from "./service";

type Context = { params: Promise<{ id: string }> };
type Services = { db: AuthDb; actor: IntakeActor; service: ReturnType<typeof createPublicationService>; id: string; requestId: string };
const requestKey = (request: Request) => parse(caseIdInput, request.headers.get("idempotency-key"));

export function createPublicationHandlers(deps: () => { auth: AuthService; db: AuthDb; atomic: RunAuthTransaction }) {
  function handle(action: (request: NextRequest, services: Services) => Promise<Response>) {
    return async (request: NextRequest, context: Context) => {
      const requestId = randomUUID();
      try {
        const { auth, db, atomic } = deps();
        const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
        if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        if (request.method !== "GET" && !mutationOrigin(request)) {
          throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
        }
        const id = parse(caseIdInput, (await context.params).id);
        return await action(request, { actor, db, service: createPublicationService(atomic), id, requestId });
      } catch (error) {
        if (error instanceof IntakeError) return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
        console.error("Publication request failed", { requestId, code: "INTERNAL_ERROR" });
        return json({ error: { code: "INTERNAL_ERROR", message: "Có lỗi khi xử lý bản công khai nội bộ.", requestId } }, 500);
      }
    };
  }

  return {
    list: handle(async (request, { db, actor, id }) =>
      json(await listPublication(db, actor, id, parse(historyPageInput, request.nextUrl.searchParams.get("page") ?? undefined)))),
    create: handle(async (request, { actor, service, id, requestId }) => {
      const input = parse(draftInput, await readJson(request));
      const data = await service.write(actor, id, { ...input, command: "CREATE_PUBLICATION" }, requestKey(request), requestId);
      return json({ data }, data.replayed ? 200 : 201);
    }),
    edit: handle(async (request, { actor, service, id, requestId }) => {
      const input = parse(draftInput, await readJson(request));
      return json({ data: await service.write(actor, id, { ...input, command: "EDIT_PUBLICATION" }, requestKey(request), requestId) });
    }),
    submit: handle(async (request, { actor, service, id, requestId }) => {
      const input = parse(versionInput, await readJson(request));
      return json({ data: await service.write(actor, id, { ...input, command: "SUBMIT_PUBLICATION" }, requestKey(request), requestId) });
    }),
    approve: handle(async (request, { db, actor, service, id }) => {
      requestKey(request);
      parse(versionInput, await readJson(request));
      return service.refuseApproval(db, actor, id);
    }),
  };
}

export const publicationHandlers = createPublicationHandlers(() => {
  const db = getProjectDatabase();
  return { db, auth: getAuthService(), atomic: (work) => db.$transaction(work) };
});
