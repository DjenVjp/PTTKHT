import { legalHandlers } from "@/modules/legal/http";

export const runtime = "nodejs";
export const POST = legalHandlers.verify;
