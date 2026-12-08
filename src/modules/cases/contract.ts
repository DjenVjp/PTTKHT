import { z } from "zod";
import { CaseAssignmentDuty, CaseStatus, ObservedVehicleType } from "../../../.local/prisma-client/enums";
import { orderedDates, vietnamDateFields } from "../../shared/vietnam-date-range";
import { idSchema, versionInput } from "../intake/contract";
import { startResolutionInput } from "../proceedings/contract";
import { closeCompliedInput } from "../proceedings/compliance-contract";

export const caseIdInput = idSchema.transform((id) => id.toLowerCase());

const reason = z.string().trim().min(1).max(500);
export const closeNoPenaltyAction = "CLOSE_NO_PENALTY";
const closeNoPenaltyInput = versionInput.extend({ action: z.literal(closeNoPenaltyAction), proposalId: caseIdInput, reason });
export const closedCaseStatuses = [CaseStatus.CLOSED_COMPLIED, CaseStatus.CLOSED_NO_PENALTY];
export const transitionInput = z.discriminatedUnion("action", [
  versionInput.extend({ action: z.literal("SUBMIT_REVIEW"), reason: reason.optional() }),
  versionInput.extend({ action: z.literal("APPROVE_CASE"), reason: reason.optional() }),
  versionInput.extend({ action: z.literal("RETURN_FOR_VERIFICATION"), reason }),
  startResolutionInput,
  closeNoPenaltyInput,
  closeCompliedInput,
]);
export const assignmentInput = versionInput.extend({
  duty: z.enum(CaseAssignmentDuty), assignedToId: caseIdInput, reason,
});
export const recoveryAction = "RECOVER_PROCESSOR_ASSIGNMENT";
export const recoveryInput = versionInput.extend({
  action: z.literal(recoveryAction), assignedToId: caseIdInput, reason,
});
export const assignmentCommandInput = z.union([assignmentInput, recoveryInput]);
export const transferInput = z.discriminatedUnion("type", [
  versionInput.extend({
    type: z.literal("INTERNAL_TRANSFER"), toUnitId: caseIdInput, processorId: caseIdInput,
    approverId: caseIdInput.optional(), reason,
  }),
  versionInput.extend({
    type: z.literal("EXTERNAL_HANDOFF"), externalTargetLabelMock: z.string().trim().min(1).max(120), reason,
  }),
]);
export const caseSorts = ["opened_desc", "occurred_desc", "occurred_asc", "number_asc", "number_desc"] as const;
export const caseFilter = z.strictObject({
  q: z.string().trim().min(1).max(100).optional(),
  status: z.enum(CaseStatus).optional(), statusGroup: z.literal("closed").optional(),
  vehicleType: z.enum(ObservedVehicleType).optional(),
  orgUnitId: caseIdInput.optional(), assignedTo: caseIdInput.optional(),
  ...vietnamDateFields,
  page: z.string().regex(/^[1-9][0-9]{0,4}$/).transform(Number).default(1),
  limit: z.string().regex(/^(?:[1-9]|[1-4][0-9]|50)$/).transform(Number).default(20),
  sort: z.enum(caseSorts).default("opened_desc"),
}).refine(orderedDates).refine(({ status, statusGroup }) => !status || !statusGroup);

export type TransitionInput = z.infer<typeof transitionInput>;
export type CloseNoPenaltyInput = z.infer<typeof closeNoPenaltyInput>;
export type AssignmentInput = z.infer<typeof assignmentInput>;
export type RecoveryInput = z.infer<typeof recoveryInput>;
export type TransferInput = z.infer<typeof transferInput>;
export type CaseFilter = z.infer<typeof caseFilter>;
