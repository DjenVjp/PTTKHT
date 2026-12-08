import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getProjectDatabase } from "../../shared/db/client";
import type { RunAuthTransaction } from "../auth/repository";
import { mutationOrigin } from "../auth/request";
import { getAuthService } from "../auth/runtime";
import type { AuthService } from "../auth/service";
import { sessionCookie } from "../auth/session-token";
import { caseIdInput } from "../cases/contract";
import { versionInput } from "../intake/contract";
import { IntakeError } from "../intake/errors";
import { json, parse, readJson } from "../intake/http";
import type { IntakeActor } from "../intake/repository";
import { editionApprovalInput, editionCreateInput, editionDiscardInput, editionSubmitInput, editionWithdrawInput } from "./edition-contract";
import { listPublicationEditions, readPublicationEdition } from "./edition-queries";
import { createPublicationEditionService } from "./editions";

type Context = { params: Promise<{ id: string }> };
const cursor = z.coerce.number().int().positive().max(2147483647).optional();
type Service = ReturnType<typeof createPublicationEditionService>;

export function createPublicationEditionHandlers(deps: () => { auth: AuthService; atomic: RunAuthTransaction; read: RunAuthTransaction }) {
  function handle(action: (request: NextRequest, ctx: { id: string; actor: IntakeActor; requestId: string;
    service: Service; read: RunAuthTransaction }) => Promise<Response>) {
    return async (request: NextRequest, context: Context) => {
      const requestId = randomUUID();
      try {
        const { auth, atomic, read } = deps();
        const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
        if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        if (request.method !== "GET" && !mutationOrigin(request)) throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
        const id = parse(caseIdInput, (await context.params).id);
        return await action(request, { actor, id, requestId, service: createPublicationEditionService(atomic), read });
      } catch (error) {
        if (error instanceof IntakeError) return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
        console.error("Publication edition request failed", { requestId, code: "INTERNAL_ERROR" });
        return json({ error: { code: "INTERNAL_ERROR", message: "Không xử lý được yêu cầu Publication nội bộ.", requestId } }, 500);
      }
    };
  }

  function mutate<T>(schema: z.ZodType<T>, command: (value: T) => Parameters<Service["write"]>[2]) {
    return handle(async (request, { actor, id, requestId, service }) => {
      const key = parse(caseIdInput, request.headers.get("idempotency-key"));
      const input = command(parse(schema, await readJson(request)));
      const data = await service.write(actor, id, input, key, requestId);
      return json({ data }, input.command === "CREATE_PUBLICATION_EDITION" && !data.replayed ? 201 : 200);
    });
  }

  return {
    list: handle(async (request, { read, actor, id }) =>
      json(await read((tx) => listPublicationEditions(tx, actor, id, parse(cursor, request.nextUrl.searchParams.get("before") ?? undefined))))),
    detail: handle(async (request, { read, actor, id }) =>
      json(await read((tx) => readPublicationEdition(tx, actor, id, parse(cursor, request.nextUrl.searchParams.get("before") ?? undefined))))),
    create: mutate(editionCreateInput, (input) => ({ ...input, command: "CREATE_PUBLICATION_EDITION" })),
    edit: mutate(versionInput, (input) => ({ ...input, command: "EDIT_PUBLICATION_EDITION" })),
    submit: mutate(editionSubmitInput, (input) => ({ ...input, command: "SUBMIT_PUBLICATION_EDITION" })),
    approve: mutate(editionApprovalInput, (input) => ({ ...input, command: "APPROVE_PUBLICATION_EDITION" })),
    withdraw: mutate(editionWithdrawInput, (input) => ({ ...input, command: "WITHDRAW_PUBLICATION_EDITION" })),
    discard: mutate(editionDiscardInput, (input) => ({ ...input, command: "DISCARD_PUBLICATION_EDITION" })),
  };
}

export const publicationEditionHandlers = createPublicationEditionHandlers(() => {
  const db = getProjectDatabase();
  return { auth: getAuthService(), atomic: (work) => db.$transaction(work, { timeout: 15_000 }),
    read: (work) => db.$transaction(work, { isolationLevel: "RepeatableRead" }) };
});
