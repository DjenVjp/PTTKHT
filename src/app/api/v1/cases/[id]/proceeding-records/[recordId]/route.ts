import { caseHandlers } from "@/modules/cases/http";

export const runtime = "nodejs";
export const GET = caseHandlers.internalDraft;
export const PATCH = caseHandlers.editInternalDraft;
