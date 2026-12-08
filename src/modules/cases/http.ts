import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { getProjectDatabase } from "../../shared/db/client";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { mutationOrigin } from "../auth/request";
import { getAuthService } from "../auth/runtime";
import type { AuthService } from "../auth/service";
import { sessionCookie } from "../auth/session-token";
import { versionInput } from "../intake/contract";
import { IntakeError } from "../intake/errors";
import { json, parse, readJson } from "../intake/http";
import type { IntakeActor } from "../intake/repository";
import { complianceHistoryInput, recordComplianceInput, reviewComplianceInput } from "../proceedings/compliance-contract";
import { readCompliance } from "../proceedings/compliance-queries";
import { writeCompliance } from "../proceedings/compliance";
import { confirmInternalDraftInput, draftHistoryInput, editInternalDraftInput, proceedingPageInput,
  proceedingWriteInput } from "../proceedings/contract";
import { listProceedings, readInternalDraft } from "../proceedings/queries";
import { linkCitizen, linkCitizenInput, readCitizenLink } from "../v2/citizen";
import { assignmentCommandInput, caseFilter, caseIdInput, transferInput, transitionInput } from "./contract";
import { caseDetail, listCases } from "./queries";
import { createCaseService } from "./service";

type Context = { params: Promise<{ id: string }> };
type DraftContext = { params: Promise<{ id: string; recordId: string }> };
type HandlerInput = { db: AuthDb; actor: IntakeActor; cases: ReturnType<typeof createCaseService>;
  atomic: RunAuthTransaction; requestId: string };

export function createCaseHandlers(deps: () => { db: AuthDb; auth: AuthService; atomic: RunAuthTransaction }) {
  function handle<Args extends [] | [Context] | [DraftContext]>(
    action: (request: NextRequest, services: HandlerInput, ...args: Args) => Promise<Response>,
  ) {
    return async (request: NextRequest, ...args: Args) => {
      const requestId = randomUUID();
      try {
        const { db, auth, atomic } = deps();
        const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
        if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        if (request.method !== "GET" && !mutationOrigin(request)) {
          throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
        }
        return await action(request, { db, actor, cases: createCaseService(db, atomic), atomic, requestId }, ...args);
      } catch (error) {
        if (error instanceof IntakeError) {
          return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
        }
        console.error("Case request failed", { requestId, code: "INTERNAL_ERROR" });
        return json({ error: { code: "INTERNAL_ERROR", message: "Có lỗi khi xử lý hồ sơ.", requestId } }, 500);
      }
    };
  }

  const resource = (action: (request: NextRequest, services: HandlerInput, id: string) => Promise<Response>) =>
    handle<[Context]>(async (request, services, context) => action(request, services, parse(caseIdInput, (await context.params).id)));
  return {
    list: handle<[]>(async (request, { db, actor }) =>
      json(await listCases(db, actor, parse(caseFilter, Object.fromEntries(request.nextUrl.searchParams))))),
    detail: resource(async (_request, { actor, db }, id) => json({ data: await caseDetail(db, actor, id) })),
    citizenLink: resource(async (_request, { actor, db }, id) => json({ data: await readCitizenLink(db, actor, id) })),
    addCitizenLink: resource(async (request, { actor, atomic, requestId }, id) => {
      const data = await linkCitizen(atomic, actor, id, parse(linkCitizenInput, await readJson(request)), requestId);
      return json({ data }, data.replayed ? 200 : 201);
    }),
    create: resource(async (request, { actor, cases, requestId }, id) => {
      const { expectedVersion } = parse(versionInput, await readJson(request));
      const key = parse(caseIdInput, request.headers.get("idempotency-key"));
      const data = await cases.create(actor, id, expectedVersion, key, requestId);
      return json({ data }, data.replayed ? 200 : 201);
    }),
    transition: resource(async (request, { actor, cases, requestId }, id) => {
      const input = parse(transitionInput, await readJson(request));
      const header = request.headers.get("idempotency-key");
      const key = header === null ? undefined : parse(caseIdInput, header);
      return json({ data: await cases.transition(actor, id, input, key, requestId) });
    }),
    compliance: resource(async (request, { actor, db }, id) => {
      const { before } = parse(complianceHistoryInput, Object.fromEntries(request.nextUrl.searchParams));
      return json(await readCompliance(db, actor, id, before));
    }),
    recordCompliance: resource(async (request, { actor, atomic, requestId }, decisionId) => {
      const input = parse(recordComplianceInput, await readJson(request));
      const key = parse(caseIdInput, request.headers.get("idempotency-key"));
      const data = await writeCompliance(atomic, actor, { kind: "RECORD_DEMO_COMPLIANCE", decisionId, input }, key, requestId);
      return json({ data }, data.replayed ? 200 : 201);
    }),
    reviewCompliance: resource(async (request, { actor, atomic, requestId }, recordId) => {
      const input = parse(reviewComplianceInput, await readJson(request));
      const key = parse(caseIdInput, request.headers.get("idempotency-key"));
      return json({ data: await writeCompliance(atomic, actor, { kind: "REVIEW_DEMO_COMPLIANCE", recordId, input }, key, requestId) });
    }),
    proceedings: resource(async (request, { actor, db }, id) =>
      json(await listProceedings(db, actor, id, parse(proceedingPageInput, Object.fromEntries(request.nextUrl.searchParams)).page))),
    draftProceeding: resource(async (request, { actor, cases, requestId }, id) => {
      const input = parse(proceedingWriteInput, await readJson(request));
      const key = parse(caseIdInput, request.headers.get("idempotency-key"));
      const data = "kind" in input && input.kind === "INTERNAL_DRAFT" ?
        await cases.writeInternalDraft(actor, id, { input }, key, requestId) :
        await cases.recordProceeding(actor, id, input, key, requestId);
      return json({ data }, data.replayed ? 200 : 201);
    }),
    internalDraft: handle<[DraftContext]>(async (request, { db, actor }, context) => {
      const { id, recordId } = await context.params;
      const { before } = parse(draftHistoryInput, Object.fromEntries(request.nextUrl.searchParams));
      return json(await readInternalDraft(db, actor, parse(caseIdInput, id), parse(caseIdInput, recordId), before));
    }),
    editInternalDraft: handle<[DraftContext]>(async (request, { actor, cases, requestId }, context) => {
      const { id, recordId } = await context.params;
      const input = parse(editInternalDraftInput, await readJson(request));
      const key = parse(caseIdInput, request.headers.get("idempotency-key"));
      return json({ data: await cases.writeInternalDraft(actor, parse(caseIdInput, id),
        { recordId: parse(caseIdInput, recordId), input }, key, requestId) });
    }),
    confirmInternalDraft: handle<[DraftContext]>(async (request, { actor, cases, requestId }, context) => {
      const { id, recordId } = await context.params;
      const input = parse(confirmInternalDraftInput, await readJson(request));
      const key = parse(caseIdInput, request.headers.get("idempotency-key"));
      return json({ data: await cases.confirmInternalDraft(actor, parse(caseIdInput, id), parse(caseIdInput, recordId),
        input, key, requestId) });
    }),
    assign: resource(async (request, { actor, cases, requestId }, id) => {
      const input = parse(assignmentCommandInput, await readJson(request));
      if ("action" in input) {
        const key = parse(caseIdInput, request.headers.get("idempotency-key"));
        return json({ data: await cases.recoverProcessor(actor, id, input, key, requestId) });
      }
      return json({ data: await cases.assign(actor, id, input, requestId) });
    }),
    transfer: resource(async (request, { actor, cases, requestId }, id) =>
      json({ data: await cases.transfer(actor, id, parse(transferInput, await readJson(request)), requestId) })),
  };
}

export const caseHandlers = createCaseHandlers(() => {
  const db = getProjectDatabase();
  return { db, auth: getAuthService(), atomic: (work) => db.$transaction(work) };
});
