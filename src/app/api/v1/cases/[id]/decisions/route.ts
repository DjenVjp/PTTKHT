import { decisionDraftHandlers } from "@/modules/proceedings/decision-draft-http";

export const runtime = "nodejs";
export const GET = decisionDraftHandlers.list;
export const POST = decisionDraftHandlers.create;
