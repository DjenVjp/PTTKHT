import { z } from "zod";
import { idSchema, versionInput } from "../intake/contract";

export const legalId = idSchema.transform((value) => value.toLowerCase());
const cleanText = (max: number) => z.string().trim().max(max).refine((value) => !value.includes("\0"));
const requiredText = (max: number) => cleanText(max).refine((value) => value.length > 0);
const httpsSource = requiredText(500).refine((value) => {
  const url = URL.parse(value);
  return url?.protocol === "https:" && /^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value) &&
    !/[\\\s]/u.test(value) && !url.username && !url.password;
});

export const createRuleInput = z.strictObject({
  title: requiredText(160),
  documentCode: requiredText(120),
  citation: requiredText(240),
  sourceUrl: httpsSource,
  notes: cleanText(800).optional().transform((value) => value || null),
  reason: requiredText(500),
});
export const editRuleInput = createRuleInput.extend(versionInput.shape);
export const reviewRuleInput = versionInput.extend({
  expectedRevision: versionInput.shape.expectedVersion,
  outcome: z.enum(["REVIEWED_INTERNAL", "NEEDS_CHANGES"]),
  reason: requiredText(500),
});
export const verifyDemoRuleInput = versionInput.extend({
  expectedRevision: versionInput.shape.expectedVersion,
  caseId: legalId,
  reason: requiredText(500),
});
export const archiveRuleInput = versionInput.extend({
  reason: requiredText(500),
  replacementId: legalId.optional().transform((value) => value ?? null),
});

export const rulePageInput = z.strictObject({
  cursor: legalId.optional(),
  limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.int().min(1).max(100)).default(20),
  openOnly: z.literal("true").optional(),
});
export const ruleHistoryInput = z.strictObject({
  before: z.string().regex(/^\d{1,10}$/).transform(Number).pipe(versionInput.shape.expectedVersion).optional(),
});

export type RuleCommand =
  | { kind: "CREATE"; fields: z.infer<typeof createRuleInput> }
  | { kind: "EDIT"; fields: z.infer<typeof editRuleInput> }
  | { kind: "REVIEW"; fields: z.infer<typeof reviewRuleInput> }
  | { kind: "ARCHIVE"; fields: z.infer<typeof archiveRuleInput> };
