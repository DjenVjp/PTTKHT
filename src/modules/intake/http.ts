import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { mutationOrigin } from "../auth/request";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import type { AuthService } from "../auth/service";
import { getAuthService } from "../auth/runtime";
import { sessionCookie } from "../auth/session-token";
import { getProjectDatabase } from "../../shared/db/client";
import { createVerificationService } from "../verification/service";
import {
  eventInput, filterInput, flagInput, idSchema, maxImageBytes, patchInput,
  reasonInput, uploadInput, verifyInput, versionInput,
} from "./contract";
import { IntakeError } from "./errors";
import type { IntakeActor } from "./repository";
import { createIntakeService } from "./service";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const invalid = () => new IntakeError("INVALID_INPUT", "Thông tin gửi lên không hợp lệ.");

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const custom = result.error.issues.find((issue) => issue.code === "custom")?.message;
    throw custom ? new IntakeError("INVALID_INPUT", custom) : invalid();
  }
  return result.data;
}

async function boundedBytes(request: Request, limit: number) {
  if (!request.body) throw invalid();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw invalid();
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, total);
  } finally {
    reader.releaseLock();
  }
}

export async function readJson(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw invalid();
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await boundedBytes(request, 16_384))) as unknown;
  } catch {
    throw invalid();
  }
}

async function readUpload(request: Request) {
  const type = request.headers.get("content-type");
  if (!type?.toLowerCase().startsWith("multipart/form-data;")) throw invalid();
  try {
    const bytes = await boundedBytes(request, maxImageBytes + 65_536);
    const form = await new Response(new Uint8Array(bytes), { headers: { "Content-Type": type } }).formData();
    if (form.getAll("file").length !== 1 || form.getAll("capturedAt").length !== 1 || form.getAll("expectedVersion").length !== 1) throw invalid();
    const file = form.get("file");
    const version = form.get("expectedVersion");
    if (!(file instanceof File) || typeof version !== "string" || !/^[0-9]{1,10}$/.test(version)) throw invalid();
    const input = parse(uploadInput, { expectedVersion: Number(version), capturedAt: form.get("capturedAt") });
    return { ...input, file };
  } catch {
    throw invalid();
  }
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: privateHeaders });
}

export type IntakeRouteContext = { params: Promise<{ id: string }> };
type Services = { actor: IntakeActor; intake: ReturnType<typeof createIntakeService>; review: ReturnType<typeof createVerificationService>; requestId: string };

export function createIntakeHandlers(deps: () => { auth: AuthService; db: AuthDb; atomic: RunAuthTransaction }) {
  function handler(action: (request: NextRequest, services: Services, id?: string) => Promise<Response>) {
    return async (request: NextRequest, context?: IntakeRouteContext) => {
      const requestId = randomUUID();
      try {
        if (request.method !== "GET" && !mutationOrigin(request)) {
          throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
        }
        const { auth, db, atomic } = deps();
        const actor = await auth.authenticate(request.cookies.get(sessionCookie)?.value);
        if (!actor) throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        const id = context ? parse(idSchema, (await context.params).id) : undefined;
        return await action(request, { actor, intake: createIntakeService(db, atomic), review: createVerificationService(atomic), requestId }, id);
      } catch (error) {
        if (!(error instanceof IntakeError)) {
          console.error("Intake request failed", { requestId, code: "INTERNAL_ERROR" });
          return json({ error: { code: "INTERNAL_ERROR", message: "Có lỗi khi xử lý yêu cầu.", requestId } }, 500);
        }
        return json({ error: { code: error.code, message: error.message, requestId } }, error.status);
      }
    };
  }

  return {
    catalog: handler(async (_request, { actor, intake }) => json({ data: await intake.catalog(actor) })),
    list: handler(async (request, { actor, intake }) => json(await intake.list(actor, parse(filterInput, Object.fromEntries(request.nextUrl.searchParams))))),
    create: handler(async (request, { actor, intake, requestId }) => {
      const data = await intake.create(actor, parse(eventInput, await readJson(request)), parse(idSchema, request.headers.get("idempotency-key")), requestId);
      return json({ data }, data.replayed ? 200 : 201);
    }),
    detail: handler(async (_request, { actor, intake }, id) => json({ data: await intake.detail(actor, id!) })),
    edit: handler(async (request, { actor, intake, requestId }, id) => {
      const input = parse(patchInput, await readJson(request));
      return json({ data: await intake.edit(actor, id!, input.expectedVersion, input.changes, requestId) });
    }),
    upload: handler(async (request, { actor, intake, requestId }, id) => {
      const input = await readUpload(request);
      return json({ data: await intake.upload(actor, id!, input.expectedVersion, input.capturedAt, input.file, requestId) }, 201);
    }),
    download: handler(async (request, { actor, intake, requestId }, id) => {
      const { bytes, mime } = await intake.download(actor, id!, requestId);
      const mode = request.nextUrl.searchParams.get("inline") === "1" ? "inline" : "attachment";
      const extension = mime === "image/png" ? "png" : "jpg";
      return new Response(new Uint8Array(bytes), { headers: {
        ...privateHeaders, "Content-Type": mime, "Content-Length": String(bytes.length),
        "Content-Disposition": `${mode}; filename="evidence-${id}.${extension}"`,
        "Content-Security-Policy": "default-src 'none'; sandbox",
      } });
    }),
    flag: handler(async (request, { actor, review, requestId }, id) => {
      const input = parse(flagInput, await readJson(request));
      return json({ data: await review.flag(actor, id!, input.expectedVersion, input.duplicateOfEventId, input.reason, requestId) });
    }),
    start: handler(async (request, { actor, review, requestId }, id) => {
      const input = parse(versionInput, await readJson(request));
      return json({ data: await review.start(actor, id!, input.expectedVersion, requestId) });
    }),
    submit: handler(async (request, { actor, review, requestId }, id) => json({
      data: await review.submit(actor, id!, parse(verifyInput, await readJson(request)), requestId),
    }, 201)),
    reopen: handler(async (request, { actor, review, requestId }, id) => {
      const input = parse(reasonInput, await readJson(request));
      return json({ data: await review.reopen(actor, id!, input.expectedVersion, input.reason, requestId) });
    }),
  };
}

export const intakeHandlers = createIntakeHandlers(() => {
  const db = getProjectDatabase();
  return { auth: getAuthService(), db, atomic: (work) => db.$transaction(work) };
});
