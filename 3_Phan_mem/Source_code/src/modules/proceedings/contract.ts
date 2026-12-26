import { z } from "zod";
import { ADMIN_REFERENCE_REGEX } from "../../shared/admin-codes";
import { noPenaltyBasis } from "../../shared/no-penalty";
import { ContactChannel, ContactOutcome, ProcedureDraftCode } from "../../../.local/prisma-client/enums";
import { idSchema, versionInput } from "../intake/contract";

const referenceMock = z.string().trim().regex(ADMIN_REFERENCE_REGEX);
const id = idSchema.transform((value) => value.toLowerCase());

export const deliveryRequired = "Cần lần gửi thành công của thông báo đã phát hành trong hồ sơ này.";
export const decisionBlocked = "Chưa xác minh căn cứ pháp lý. Ban hành quyết định đang bị khóa.";

export const startResolutionInput = versionInput.extend({
  action: z.literal("START_RESOLUTION"),
  contact: z.strictObject({
    channel: z.enum(ContactChannel),
    outcome: z.enum(ContactOutcome),
    referenceMock,
  }),
});

export const procedureDraftInput = versionInput.extend({
  procedureCode: z.enum(ProcedureDraftCode),
  referenceMock,
});

const draftText = (limit: number) => z.string().trim().max(limit).refine((value) => !value.includes("\0"));
const optionalDraftText = (limit: number) => draftText(limit).default("").transform((value) => value || null);
const requiredDraftText = (limit: number) => draftText(limit).pipe(z.string().min(1));
const draftRevision = z.number().int().positive().max(2_147_483_647);
const draftContent = {
  content: z.string().trim().min(1).max(2000).refine((value) => !value.includes("\0")),
  workDetails: optionalDraftText(800),
  notes: optionalDraftText(800),
  basisSource: optionalDraftText(300),
  evidenceIds: z.array(id).max(8).refine((ids) => new Set(ids).size === ids.length)
    .default([]).transform((ids) => ids.toSorted()),
};

export const internalDraftInput = procedureDraftInput.extend({
  kind: z.literal("INTERNAL_DRAFT"),
  ...draftContent,
});

export const editInternalDraftInput = versionInput.extend({
  expectedRevision: draftRevision,
  ...draftContent,
});

export const confirmInternalDraftInput = versionInput.extend({
  expectedRevision: draftRevision,
  driverNameMock: requiredDraftText(120),
  driverReference: referenceMock,
  driverIdentification: requiredDraftText(300),
  driverPresentAndCooperating: z.literal(true),
  preparedAtLocation: requiredDraftText(160),
  preparationReason: requiredDraftText(300),
  driverStatement: requiredDraftText(800),
  preparerSigned: z.literal(true),
  driverSigned: z.literal(true),
  copyDelivered: z.literal(true),
});

export const draftHistoryInput = z.strictObject({
  before: z.string().regex(/^[1-9][0-9]{0,9}$/).transform(Number)
    .pipe(z.number().int().max(2_147_483_647)).optional(),
});

export const noPenaltyProposalInput = versionInput.extend({
  kind: z.literal("NO_PENALTY_PROPOSAL"),
  basisCode: z.literal(noPenaltyBasis),
  evidenceId: id,
  reason: z.string().trim().min(1).max(500),
});
export const proceedingWriteInput = z.union([procedureDraftInput, noPenaltyProposalInput, internalDraftInput]);

export const proceedingPageInput = z.strictObject({
  page: z.string().regex(/^[1-9][0-9]{0,4}$/).transform(Number).default(1),
});

const legacyIssueInput = versionInput.extend({
  penaltyRuleId: id,
  targetPartyId: id,
  recordIds: z.array(id).max(20).refine((ids) => new Set(ids).size === ids.length),
  authorityProfileId: id,
  reason: z.string().trim().min(1).max(500).optional(),
});
const demoDecisionVersionInput = versionInput.extend({ expectedCaseVersion: versionInput.shape.expectedVersion });
const demoIssueInput = demoDecisionVersionInput.extend({
  penaltyRuleId: id,
  penaltyRuleRevision: draftRevision,
  proceedingRecordId: id,
  proceedingRevision: draftRevision,
  driverReference: referenceMock,
});
export const issueDecisionInput = z.union([legacyIssueInput, demoIssueInput]);
export const deliverDecisionInput = demoDecisionVersionInput.extend({
  receiptConfirmed: z.literal(true),
  notes: optionalDraftText(500),
});

export type StartResolutionInput = z.infer<typeof startResolutionInput>;
export type ProcedureDraftInput = z.infer<typeof procedureDraftInput>;
export type InternalDraftInput = z.infer<typeof internalDraftInput>;
export type EditInternalDraftInput = z.infer<typeof editInternalDraftInput>;
export type ConfirmInternalDraftInput = z.infer<typeof confirmInternalDraftInput>;
export type NoPenaltyProposalInput = z.infer<typeof noPenaltyProposalInput>;
export type IssueDecisionInput = z.infer<typeof issueDecisionInput>;
export type DemoIssueInput = z.infer<typeof demoIssueInput>;
export type DeliverDecisionInput = z.infer<typeof deliverDecisionInput>;
