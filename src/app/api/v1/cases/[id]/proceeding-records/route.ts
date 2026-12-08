import { caseHandlers } from "@/modules/cases/http";

export const runtime = "nodejs";
export const GET = caseHandlers.proceedings;
export const POST = caseHandlers.draftProceeding;
