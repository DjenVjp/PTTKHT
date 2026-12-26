import { z } from "zod";
import { ADMIN_REFERENCE_REGEX } from "../../shared/admin-codes";
import { idSchema, timestampSchema, versionInput } from "../intake/contract";

export const closeCompliedAction = "CLOSE_COMPLIED";
const detail = z.string().trim().min(1).max(500);
const revision = z.int().min(1).max(2147483646);
const decisionVersion = { expectedDecisionVersion: revision };
const forDecision = versionInput.extend(decisionVersion);
export const citizenPaymentInput = forDecision;

export const recordComplianceInput = forDecision.extend({
  receiptCode: z.string().trim().regex(ADMIN_REFERENCE_REGEX, "Dùng mã biên lai hợp lệ dạng BL-HN-… hoặc DEMO-…"),
  paidAmount: z.int().positive().max(2147483647),
  paidAt: timestampSchema,
  notes: detail,
});

export const reviewComplianceInput = z.discriminatedUnion("outcome", [
  forDecision.extend({ outcome: z.literal("VERIFIED"), expectedRevision: revision }),
  forDecision.extend({ outcome: z.literal("REJECTED"), expectedRevision: revision, reason: detail }),
]);

export const closeCompliedInput = forDecision.extend({
  action: z.literal(closeCompliedAction),
  decisionId: idSchema.transform((id) => id.toLowerCase()),
  recordId: idSchema.transform((id) => id.toLowerCase()),
  expectedRevision: revision,
});

export const complianceHistoryInput = z.strictObject({
  before: z.string().regex(/^[1-9][0-9]{0,8}$/).transform(Number).optional(),
});

export type ComplianceCommand =
  | { kind: "SUBMIT_V2_PAYMENT"; caseId: string; input: z.infer<typeof citizenPaymentInput> }
  | { kind: "RECORD_DEMO_COMPLIANCE"; decisionId: string; input: z.infer<typeof recordComplianceInput> }
  | { kind: "REVIEW_DEMO_COMPLIANCE"; recordId: string; input: z.infer<typeof reviewComplianceInput> }
  | { kind: typeof closeCompliedAction; caseId: string; input: z.infer<typeof closeCompliedInput> };
