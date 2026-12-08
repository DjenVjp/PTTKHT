import { z } from "zod";
import { caseIdInput } from "../cases/contract";
import { versionInput } from "../intake/contract";

export const editionPurpose = "INITIAL_NOTICE_UPDATE";
export const editionSchemaVersion = 1;
export const editionPolicyVersion = "8D-2-DEMO-1";

export const editionSnapshot = z.strictObject({
  vehicleType: z.enum(["CAR", "MOTORCYCLE", "OTHER"]),
  demoPlate: z.string().regex(/^DEMO-[0-9]{6}$/),
  violationDate: z.iso.date(),
  demoArea: z.enum(["DEMO_AREA_A", "DEMO_AREA_B"]),
  behaviorGroup: z.enum(["SIGNAL", "LANE", "SPEED"]),
  demoStatus: z.literal("NOTICE_RECORDED"),
});
export type EditionSnapshot = z.infer<typeof editionSnapshot>;

const contentVersion = versionInput.shape.expectedVersion;
const targetVersion = z.strictObject({ id: caseIdInput, rowVersion: versionInput.shape.expectedVersion });
export const editionCreateInput = z.strictObject({
  expectedCaseVersion: versionInput.shape.expectedVersion,
  purpose: z.enum([editionPurpose, "RESOLUTION_UPDATE"]),
  expectedCurrent: targetVersion.nullable(),
  reason: z.literal("CORRECT_DEMO_CONTENT").optional(),
}).refine((input) => Boolean(input.expectedCurrent) === Boolean(input.reason), {
  message: "Đính chính cần đúng bản đang phát hành và mã lý do.",
});
export const editionSubmitInput = versionInput.extend({ contentVersion });
export const editionApprovalInput = versionInput.extend({
  contentVersion,
  previewDigest: z.string().regex(/^[0-9a-f]{64}$/),
  expectedCurrent: targetVersion.nullable(),
});
export const editionWithdrawInput = versionInput.extend({ reason: z.enum(["INCORRECT_DEMO_CONTENT", "DEMO_ENDED"]) });
export const editionDiscardInput = versionInput.extend({
  reason: z.enum(["SOURCE_OR_POLICY_CHANGED", "SUBMITTER_INELIGIBLE", "BASE_CHANGED", "ABANDONED"]),
});
export const editionCommand = z.discriminatedUnion("command", [
  editionCreateInput.safeExtend({ command: z.literal("CREATE_PUBLICATION_EDITION") }),
  versionInput.extend({ command: z.literal("EDIT_PUBLICATION_EDITION") }),
  editionSubmitInput.extend({ command: z.literal("SUBMIT_PUBLICATION_EDITION") }),
  editionApprovalInput.extend({ command: z.literal("APPROVE_PUBLICATION_EDITION") }),
  editionWithdrawInput.extend({ command: z.literal("WITHDRAW_PUBLICATION_EDITION") }),
  editionDiscardInput.extend({ command: z.literal("DISCARD_PUBLICATION_EDITION") }),
]);

export const publicationReviewActions = {
  approve: "APPROVE_PUBLICATION",
  replace: "REPLACE_PUBLICATION",
  withdraw: "WITHDRAW_PUBLICATION",
  discard: "DISCARD_PUBLICATION_CANDIDATE",
} as const;
export const publicationReviewInput = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.enum([publicationReviewActions.approve, publicationReviewActions.replace]),
    submission: z.strictObject({ submittedById: caseIdInput, submittedAssignmentId: caseIdInput }),
  }),
  z.strictObject({ action: z.enum([publicationReviewActions.withdraw, publicationReviewActions.discard]) }),
]);
export type PublicationReview = z.input<typeof publicationReviewInput>;
