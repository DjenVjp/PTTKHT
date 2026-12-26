import { decisionDraftHandlers } from "@/modules/proceedings/decision-draft-http";

export const runtime = "nodejs";
export const GET = decisionDraftHandlers.read;
export const PATCH = decisionDraftHandlers.edit;
