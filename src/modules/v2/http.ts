import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { getProjectDatabase } from "../../shared/db/client";
import { getProjectProfile } from "../../shared/project-profile";
import { createAuthHandlers } from "../auth/http";
import { reserveCitizenLookup } from "../auth/rate-limit";
import { mutationOrigin } from "../auth/request";
import { caseIdInput } from "../cases/contract";
import { IntakeError } from "../intake/errors";
import { json, parse, readJson } from "../intake/http";
import { missing } from "../intake/repository";
import { writeCompliance } from "../proceedings/compliance";
import { citizenPaymentInput } from "../proceedings/compliance-contract";
import { citizenCookie, citizenRegistration, getCitizenAuth, registerCitizen } from "./account";
import { citizenCase, citizenCaseFilter, citizenEvidence, citizenLookupInput, citizenOverview, listCitizenCases, lookupCitizenCases } from "./portal";
import { v2Connection } from "./scope";

type Context = { params: Promise<{ id: string }> };
type EvidenceContext = { params: Promise<{ id: string; evidenceId: string }> };
type Actor = NonNullable<Awaited<ReturnType<ReturnType<typeof getCitizenAuth>["authenticate"]>>>;

function handle<Args extends [] | [Context] | [EvidenceContext]>(
  action: (request: NextRequest, requestId: string, ...args: Args) => Promise<Response>,
) {
  return async (request: NextRequest, ...args: Args) => {
    const requestId = randomUUID();
    try {
      if (getProjectProfile() !== "v2" || !await v2Connection(getProjectDatabase())) throw missing();
      if (request.method !== "GET" && !mutationOrigin(request)) {
        throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
      }
      return await action(request, requestId, ...args);
    } catch (error) {
      if (error instanceof IntakeError) return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
      console.error("V2 citizen request failed", { requestId });
      return json({ error: { code: "INTERNAL_ERROR", message: "Có lỗi khi xử lý yêu cầu. Hãy thử lại.", requestId } }, 500);
    }
  };
}

function authenticated<Args extends [] | [Context] | [EvidenceContext]>(
  action: (request: NextRequest, actor: Actor, requestId: string, ...args: Args) => Promise<Response>,
) {
  return handle<Args>(async (request, requestId, ...args) => {
    const actor = await getCitizenAuth().authenticate(request.cookies.get(citizenCookie)?.value);
    if (!actor) throw new IntakeError("UNAUTHENTICATED", "Hãy đăng nhập bằng tài khoản người dân mô phỏng.");
    return action(request, actor, requestId, ...args);
  });
}

function lookupClientKey(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const ip = forwarded || realIp || "loopback";
  const agent = (request.headers.get("user-agent") ?? "").trim().slice(0, 120);
  return ip + "|" + agent;
}

const auth = createAuthHandlers(getCitizenAuth, citizenCookie);

export const citizenHandlers = {
  login: handle<[]>((request) => auth.login(request)),
  logout: handle<[]>((request) => auth.logout(request)),
  register: handle<[]>(async (request, requestId) => {
    const db = getProjectDatabase();
    const input = parse(citizenRegistration, await readJson(request));
    const outcome = await registerCitizen(db, (work) => db.$transaction(work), input, requestId);
    if ("data" in outcome) return json({ data: outcome.data }, 201);
    const response = json({ error: { code: "RATE_LIMITED", message: "Đã thử đăng ký quá nhiều lần. Hãy thử lại sau.", requestId } }, 429);
    response.headers.set("Retry-After", String(outcome.retryAfter));
    return response;
  }),
  overview: authenticated<[]>(async (_request, actor) => json({ data: await citizenOverview(getProjectDatabase(), actor) })),
  cases: authenticated<[]>(async (request, actor) => json(await listCitizenCases(getProjectDatabase(), actor,
    parse(citizenCaseFilter, Object.fromEntries(request.nextUrl.searchParams))))),
  lookup: handle<[]>(async (request, requestId) => {
    const db = getProjectDatabase();
    const retryAfter = await db.$transaction((tx) => reserveCitizenLookup(tx, lookupClientKey(request)));
    if (retryAfter) {
      const response = json({ error: { code: "RATE_LIMITED", message: "Bạn đã tra cứu quá nhiều lần. Vui lòng thử lại sau ít phút.", requestId } }, 429);
      response.headers.set("Retry-After", String(retryAfter));
      return response;
    }
    const input = citizenLookupInput.safeParse(await readJson(request));
    if (!input.success) {
      const reason = input.error.issues.find((issue) => issue.code === "custom")?.message;
      throw new IntakeError("INVALID_INPUT", reason ?? "Vui lòng chọn loại phương tiện và nhập biển kiểm soát Việt Nam hợp lệ.");
    }
    return json(await lookupCitizenCases(db, input.data));
  }),
  detail: authenticated<[Context]>(async (_request, actor, _requestId, context) =>
    json({ data: await citizenCase(getProjectDatabase(), actor, parse(caseIdInput, (await context.params).id)) })),
  payment: authenticated<[Context]>(async (request, actor, requestId, context) => {
    const caseId = parse(caseIdInput, (await context.params).id);
    const input = parse(citizenPaymentInput, await readJson(request));
    const key = parse(caseIdInput, request.headers.get("Idempotency-Key"));
    const db = getProjectDatabase();
    const data = await writeCompliance((work) => db.$transaction(work), actor, { kind: "SUBMIT_V2_PAYMENT", caseId, input }, key, requestId);
    return json({ data: { status: data.complianceStatus, version: data.version, replayed: data.replayed } }, data.replayed ? 200 : 201);
  }),
  evidence: authenticated<[EvidenceContext]>(async (_request, actor, requestId, context) => {
    const { id, evidenceId } = await context.params;
    const file = await citizenEvidence(getProjectDatabase(), actor, parse(caseIdInput, id), parse(caseIdInput, evidenceId), requestId);
    const extension = file.mime === "image/png" ? "png" : "jpg";
    return new Response(new Uint8Array(file.bytes), { headers: {
      "Cache-Control": "private, no-store", "Content-Type": file.mime, "Content-Length": String(file.bytes.length),
      "Content-Disposition": 'inline; filename="anh-chung-cu-vi-pham.' + extension + '"',
      "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff",
    } });
  }),
};
