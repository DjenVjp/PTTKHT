import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { getProjectDatabase } from "../../shared/db/client";
import type { RunAuthTransaction } from "../auth/repository";
import { mutationOrigin } from "../auth/request";
import { getAuthService } from "../auth/runtime";
import type { AuthService } from "../auth/service";
import { sessionCookie } from "../auth/session-token";
import { caseIdInput } from "../cases/contract";
import { IntakeError } from "../intake/errors";
import { json, parse, readJson } from "../intake/http";
import { deliverDecisionInput, issueDecisionInput } from "./contract";
import { writeDemoDecision } from "./decision";

export function createDecisionIssueHandler(deps: () => { auth: AuthService; atomic: RunAuthTransaction }, delivery = false) {
  return async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const requestId = randomUUID();
    try {
      const { auth, atomic } = deps();
      const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
      if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
      if (!mutationOrigin(request)) throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
      const id = parse(caseIdInput, (await context.params).id).toLowerCase();
      const key = parse(caseIdInput, request.headers.get("idempotency-key")).toLowerCase();
      const body = await readJson(request);
      const command = delivery ? { kind: "RECORD_DEMO_DECISION_DELIVERY", input: parse(deliverDecisionInput, body) } as const :
        { kind: "ISSUE_DEMO_DECISION", input: parse(issueDecisionInput, body) } as const;
      return json({ data: await writeDemoDecision(atomic, actor, id, command, key, requestId) });
    } catch (error) {
      if (error instanceof IntakeError) {
        return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
      }
      console.error("Decision issue request failed", { requestId, code: "INTERNAL_ERROR" });
      return json({ error: { code: "INTERNAL_ERROR", message: "Có lỗi khi xử lý yêu cầu.", requestId } }, 500);
    }
  };
}

const dependencies = (): { auth: AuthService; atomic: RunAuthTransaction } => ({
  auth: getAuthService(), atomic: (work) => getProjectDatabase().$transaction(work),
});
export const issueDecisionHandler = createDecisionIssueHandler(dependencies);
export const deliverDecisionHandler = createDecisionIssueHandler(dependencies, true);
