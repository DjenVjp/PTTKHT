import { createHash } from "node:crypto";
import { getProjectProfile } from "../../shared/project-profile";
import type { Prisma } from "../../../.local/prisma-client/client";
import type { SanctionDecisionCommand } from "../../../.local/prisma-client/enums";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { lockCaseAuthorization, lockScopedCase, requireLiveCaseSession } from "../cases/authorization-lock";
import { assigned, business, invalidState, isEligiblePerson, requireCase, staleCase } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { missing, orgScope, refused, type IntakeActor } from "../intake/repository";
import { intactCaseEvidence } from "./case-evidence";
import { deliveryRequired } from "./contract";
import type { DecisionDraftCommand } from "./decision-draft-contract";
import { closureContact, closureDecision, proposalEvidenceRequired } from "./no-penalty";

export const activeDecisionBlock = "Hồ sơ đã có nháp quyết định đang hoạt động.";
export const decisionCaseBlock = "Chỉ thao tác với hồ sơ đang giải quyết và đã ghi nhận liên hệ.";
export const proceedingRequired = "Cần chọn bản nháp biên bản cùng hồ sơ để trình nội bộ.";
export const staleProceeding = "Nháp biên bản có phiên bản mới. Hãy đối chiếu và chọn lại trước khi trình.";
const staleDecision = () => new IntakeError("CONFLICT_VERSION", "Nháp quyết định đã thay đổi. Vui lòng đối chiếu bản mới.");
const keyReused = () => new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
const reasons: Partial<Record<SanctionDecisionCommand, string>> = {
  CREATE_DECISION_DRAFT: "Tạo nháp quyết định nội bộ.",
  EDIT_DECISION_DRAFT: "Lưu phiên bản nội dung mới.",
  SUBMIT_DECISION_DRAFT: "Ghim phiên bản để xem nội bộ.",
};

const decisionState = { id: true, status: true, currentRevision: true, version: true, submittedRevision: true } as const;
const receiptResult = { decisionId: true, status: true, version: true, revision: true, caseVersion: true } as const;

export function decisionAssigneeScope(actor: IntakeActor, duty: "PROCESSOR" | "APPROVER"): Prisma.ViolationCaseWhereInput {
  const unitId = actor.user.orgUnit.id;
  return {
    orgUnitId: unitId,
    orgUnit: orgScope(actor, [duty]),
    assignments: { some: { duty, endedAt: null, assignedToId: actor.user.id, assignedTo: { orgUnitId: unitId } } },
  };
}

async function decisionCaseId(db: AuthDb, actor: IntakeActor, id: string) {
  const decision = await db.sanctionDecision.findFirst({
    where: { id, currentRevision: { not: null }, case: decisionAssigneeScope(actor, "PROCESSOR") },
    select: { caseId: true },
  });
  if (!decision) {
    await requireLiveCaseSession(db, actor);
    throw missing();
  }
  return decision.caseId;
}

export function createDecisionDraftService(atomic: RunAuthTransaction) {
  function write(actor: IntakeActor, target: string, input: DecisionDraftCommand, key: string, requestId: string) {
    const identity = { actorId: actor.user.id, command: input.command, key };
    const requestHash = createHash("sha256").update(JSON.stringify({ target, input })).digest("hex");
    return atomic(async (tx) => {
      const creating = input.command === "CREATE_DECISION_DRAFT";
      const caseId = creating ? target : await decisionCaseId(tx, actor, target);
      const scoped = await lockScopedCase(tx, actor, caseId, "PROCESSOR");
      if (!creating) await tx.$queryRaw`SELECT id FROM sanction_decisions WHERE id = ${target}::uuid FOR UPDATE`;
      await lockCaseAuthorization(tx, actor, scoped.orgUnitId);
      await requireLiveCaseSession(tx, actor);
      const row = await requireCase(tx, actor, caseId, ["PROCESSOR"]);
      if (assigned(row, "PROCESSOR") !== actor.user.id || !await isEligiblePerson(tx, row.orgUnitId, "PROCESSOR", actor.user.id)) {
        throw refused();
      }

      const receipt = await tx.sanctionDecisionReceipt.findUnique({
        where: { actorId_command_key: identity }, select: { ...receiptResult, requestHash: true },
      });
      if (receipt) {
        if (receipt.requestHash !== requestHash) throw keyReused();
        return { decisionId: receipt.decisionId, status: receipt.status, version: receipt.version,
          revision: receipt.revision, caseVersion: receipt.caseVersion, replayed: true };
      }

      if (row.version !== input.expectedCaseVersion) throw staleCase();
      if (row.status !== "UNDER_RESOLUTION") throw invalidState();
      if (!await closureContact(tx, caseId)) throw business(deliveryRequired);

      const previous = creating ? null : await tx.sanctionDecision.findFirst({
        where: { id: target, caseId, currentRevision: { not: null } }, select: decisionState,
      });
      const withdrawing = input.command === "WITHDRAW_DECISION_DRAFT";
      const submitting = input.command === "SUBMIT_DECISION_DRAFT";
      if (creating) {
        if (await closureDecision(tx, caseId)) throw new IntakeError("INVALID_TRANSITION", activeDecisionBlock);
      } else {
        if (!previous?.currentRevision) throw missing();
        if (previous.version !== input.expectedVersion) throw staleDecision();
        if (previous.status !== "DRAFT" && !(withdrawing && previous.status === "PENDING_APPROVAL")) throw invalidState();
      }

      if ("content" in input) {
        const ref = input.proceedingRef;
        if (getProjectProfile() === "v2" && (!ref || !await tx.procedureDraftConfirmation.findFirst({
          where: { recordId: ref.recordId, revision: ref.revision, draft: { record: { caseId } } },
          select: { recordId: true },
        }))) throw business("Hãy tham chiếu biên bản đã xác nhận trong hồ sơ này.");
        if (ref && !await tx.procedureDraftRevision.findFirst({
          where: { recordId: ref.recordId, revision: ref.revision, record: { caseId, kind: "PROCEDURE_DRAFT" } },
          select: { revision: true },
        })) throw business("Nháp biên bản tham chiếu không thuộc hồ sơ hoặc không tồn tại.");
        if (!await intactCaseEvidence(tx, row, input.evidenceIds)) throw business(proposalEvidenceRequired);
      } else if (submitting) {
        // UC-07 locks this same Case before appending a revision.
        const revision = await tx.sanctionDecisionRevision.findUniqueOrThrow({
          where: { decisionId_revision: { decisionId: target, revision: previous!.currentRevision! } },
          select: { proceedingRecordId: true, proceedingRevision: true, evidence: { select: { evidenceId: true } } },
        });
        if (!revision.proceedingRecordId) throw business(proceedingRequired);
        const latest = await tx.procedureDraftRevision.findFirst({
          where: { recordId: revision.proceedingRecordId, record: { caseId, kind: "PROCEDURE_DRAFT" } },
          orderBy: { revision: "desc" }, select: { revision: true },
        });
        if (!latest || latest.revision !== revision.proceedingRevision) {
          throw new IntakeError("CONFLICT_VERSION", staleProceeding);
        }
        if (!await intactCaseEvidence(tx, row, revision.evidence.map(({ evidenceId }) => evidenceId))) {
          throw business(proposalEvidenceRequired);
        }
      }

      const revision = (previous?.currentRevision ?? 0) + ("content" in input ? 1 : 0);
      const version = (previous?.version ?? 0) + 1;
      const status = submitting ? "PENDING_APPROVAL" : withdrawing ? "WITHDRAWN" : "DRAFT";
      const decision = previous ?? await tx.sanctionDecision.create({
        data: { caseId, currentRevision: revision }, select: decisionState,
      });
      if (previous) {
        const updated = await tx.sanctionDecision.updateMany({
          where: { id: decision.id, version: previous.version, status: previous.status },
          data: {
            currentRevision: revision, version, status,
            ...(submitting && { submittedRevision: revision, submittedById: actor.user.id, submittedAt: new Date() }),
            ...(withdrawing && { withdrawnById: actor.user.id, withdrawnAt: new Date(), withdrawalReason: input.reason }),
          },
        });
        if (updated.count !== 1) throw staleDecision();
      }
      if ("content" in input) {
        await tx.sanctionDecisionRevision.create({ data: {
          decisionId: decision.id, revision, content: input.content, notes: input.notes,
          proceedingRecordId: input.proceedingRef?.recordId, proceedingRevision: input.proceedingRef?.revision,
          savedById: actor.user.id, evidenceCount: input.evidenceIds.length,
          evidence: { createMany: { data: input.evidenceIds.map((evidenceId) => ({ evidenceId })) } },
        } });
      }
      const result = { decisionId: decision.id, status, version, revision, caseVersion: row.version } as const;
      await tx.auditLog.create({ data: {
        actorUserId: actor.user.id, orgUnitId: row.orgUnitId, effectiveRoleCode: "PROCESSOR",
        entityType: "SanctionDecision", entityId: decision.id, action: input.command,
        reason: withdrawing ? input.reason : reasons[input.command], requestId, oldVersion: previous?.version, newVersion: version,
        ...(previous && { beforeJson: { status: previous.status, revision: previous.currentRevision,
          submittedRevision: previous.submittedRevision } }),
        afterJson: { caseId, status, revision, submittedRevision: submitting ? revision : decision.submittedRevision },
      } });
      const stored = await tx.sanctionDecisionReceipt.createMany({
        data: { ...identity, requestHash, ...result }, skipDuplicates: true,
      });
      if (stored.count !== 1) throw keyReused();
      await requireLiveCaseSession(tx, actor);
      return { ...result, replayed: false };
    });
  }

  return { write };
}
