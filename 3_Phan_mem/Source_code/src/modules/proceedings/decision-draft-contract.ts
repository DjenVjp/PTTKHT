import { z } from "zod";
import { idSchema, versionInput } from "../intake/contract";

const id = idSchema.transform((value) => value.toLowerCase());
const positive = z.int().min(1).max(2_147_483_646);
const text = (limit: number) => z.string().trim().max(limit).refine((value) => !value.includes("\0"));

const caseVersion = z.strictObject({ expectedCaseVersion: positive });
const content = {
  content: text(2000).pipe(z.string().min(1)),
  notes: text(800).optional().transform((value) => value || null),
  proceedingRef: z.strictObject({ recordId: id, revision: positive }).optional(),
  evidenceIds: z.array(id).max(8).refine((ids) => new Set(ids).size === ids.length)
    .default([]).transform((ids) => ids.toSorted()),
};

export const createDecisionDraftInput = caseVersion.extend(content);
export const decisionDraftVersionInput = versionInput.extend(caseVersion.shape);
export const editDecisionDraftInput = decisionDraftVersionInput.extend(content);
export const withdrawDecisionDraftInput = decisionDraftVersionInput.extend({ reason: text(500).pipe(z.string().min(1)) });
export const decisionListInput = z.strictObject({
  page: z.string().regex(/^[1-9][0-9]{0,4}$/).transform(Number).optional(),
  sourcesPage: z.string().regex(/^[1-9][0-9]{0,4}$/).transform(Number).optional(),
});

export type DecisionDraftCommand =
  | ({ command: "CREATE_DECISION_DRAFT" } & z.infer<typeof createDecisionDraftInput>)
  | ({ command: "EDIT_DECISION_DRAFT" } & z.infer<typeof editDecisionDraftInput>)
  | ({ command: "SUBMIT_DECISION_DRAFT" } & z.infer<typeof decisionDraftVersionInput>)
  | ({ command: "WITHDRAW_DECISION_DRAFT" } & z.infer<typeof withdrawDecisionDraftInput>);
