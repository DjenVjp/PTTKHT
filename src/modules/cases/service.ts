import { createHash } from "node:crypto";
import type { Prisma } from "../../../.local/prisma-client/client";
import type { CaseAssignmentDuty, CaseReceiptCommand, CaseStatus, RoleCode } from "../../../.local/prisma-client/enums";
import { getProjectProfile } from "../../shared/project-profile";
import { isV2Case, requireV2Staff } from "../v2/scope";
import { noPenaltyBasis } from "../../shared/no-penalty";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { IntakeError } from "../intake/errors";
import { orgScope, refused, requireEvent, requireVersion, type IntakeActor } from "../intake/repository";
import { activeNotice, activeNoticeTransferBlock, successfulDelivery } from "../notifications/activity";
import { intactCaseEvidence } from "../proceedings/case-evidence";
import { closeCompliedAction } from "../proceedings/compliance-contract";
import { writeCompliance } from "../proceedings/compliance";
import { confirmationContact, confirmationEvidenceRequired, confirmationSnapshot, confirmedDraftBlock } from "../proceedings/confirmations";
import { deliveryRequired, type ConfirmInternalDraftInput, type EditInternalDraftInput, type InternalDraftInput, type NoPenaltyProposalInput,
  type ProcedureDraftInput, type StartResolutionInput } from "../proceedings/contract";
import { appendInternalDraft, findInternalDraft } from "../proceedings/drafts";
import { closureContact, closureEvidence, latestClosureProposal, latestProposalRequired, proposalEvidenceRequired,
  requireClosureContext, selfApprovalBlocked } from "../proceedings/no-penalty";
import { appendProceeding, proceedingReceipt } from "../proceedings/records";
import { lockCaseSource, verifiedCaseSource } from "../verification/case-source";
import { withdrawPublicationOnClose } from "../publications/editions";
import { lockCaseAuthorization, lockScopedCase, requireLiveCaseSession } from "./authorization-lock";
import { lockWriteIdentity } from "../auth/write-identity";
import { closeNoPenaltyAction, recoveryAction, type AssignmentInput, type CloseNoPenaltyInput, type RecoveryInput,
  type TransferInput, type TransitionInput } from "./contract";
import {
  assignable, assigned, authorityAllows, business, caseAuthority, invalidState, isEligiblePerson, lockCase, recoverable,
  requireAuthority, requireCase, staleCase, transferable, type StoredCase,
} from "./policy";

const caseResult = { id: true, caseNumber: true, status: true, version: true } satisfies Prisma.ViolationCaseSelect;
const alreadyCreated = () => new IntakeError("INVALID_TRANSITION", "Bản ghi đã được dùng để lập hồ sơ.");
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const uniqueConflict = (error: unknown) => error instanceof Error && "code" in error && error.code === "P2002";

async function eligiblePerson(db: AuthDb, unitId: string, duty: CaseAssignmentDuty, id: string) {
  if (!await isEligiblePerson(db, unitId, duty, id)) {
    throw business("Nhân sự được chọn phải đang hoạt động và có vai trò phù hợp trong đơn vị nhận.");
  }
  if (duty === "APPROVER") {
    const authority = await caseAuthority(db, id, unitId);
    if (!authorityAllows(authority, "APPROVE_CASE") || !authorityAllows(authority, "RETURN_FOR_VERIFICATION")) {
      throw business("Người được giao duyệt cần thẩm quyền mô phỏng để duyệt và trả hồ sơ.");
    }
  }
}

type CaseFacts = Pick<StoredCase, "eventId" | "occurredAt" | "plateObserved" | "plateNormalized" | "vehicleTypeObserved" |
  "locationText" | "originUnitName" | "violationTypeId" | "violationName">;

function auditFacts(facts: CaseFacts) {
  const { eventId, occurredAt, plateObserved, plateNormalized, vehicleTypeObserved, locationText,
    originUnitName, violationTypeId, violationName } = facts;
  return { eventId, occurredAt: occurredAt.toISOString(), plateObserved, plateNormalized, vehicleTypeObserved,
    locationText, originUnitName, violationTypeId, violationName };
}

async function audit(db: AuthDb, actor: IntakeActor, requestId: string, role: RoleCode, action: string,
  next: { id: string; orgUnitId: string; status: string; version: number; verificationRevision: number },
  previous?: StoredCase, reason?: string, changes: Prisma.InputJsonObject = {},
) {
  await db.auditLog.create({ data: {
    actorUserId: actor.user.id, orgUnitId: previous?.orgUnitId ?? next.orgUnitId,
    effectiveRoleCode: role, entityType: "ViolationCase", entityId: next.id,
    action, reason, requestId, oldVersion: previous?.version, newVersion: next.version,
    ...(previous && { beforeJson: { status: previous.status, orgUnitId: previous.orgUnitId,
      verificationRevision: previous.verificationRevision,
      ...(previous.verificationRevision !== next.verificationRevision && { snapshot: auditFacts(previous) }),
      ...Object.fromEntries(previous.assignments.map((a) => [a.duty, a.assignedToId])) } }),
    afterJson: { status: next.status, orgUnitId: next.orgUnitId, verificationRevision: next.verificationRevision, ...changes },
  } });
}

async function updateCase(db: AuthDb, actor: IntakeActor, row: StoredCase, role: RoleCode,
  data: Prisma.ViolationCaseUncheckedUpdateManyInput = {},
) {
  await lockCase(db, row.id);
  await lockWriteIdentity(db, actor.id, actor.user.id);
  const changed = await db.violationCase.updateMany({
    where: { id: row.id, version: row.version, orgUnitId: row.orgUnitId, orgUnit: orgScope(actor, [role]) },
    data: { ...data, version: { increment: 1 } },
  });
  if (!changed.count) {
    await requireCase(db, actor, row.id, [role]);
    throw staleCase();
  }
  return db.violationCase.findUniqueOrThrow({ where: { id: row.id },
    select: { ...caseResult, orgUnitId: true, verificationRevision: true } });
}

function outcome(data: { id: string; caseNumber: string; status: CaseStatus; version: number }) {
  const { id, caseNumber, status, version } = data;
  return { id, caseNumber, status, version };
}

function addAssignment(db: AuthDb, caseId: string, duty: CaseAssignmentDuty, assignedToId: string,
  assignedById: string, reason: string, time = new Date(),
) {
  return db.caseAssignment.create({ data: { caseId, duty, assignedToId, assignedById, reason, assignedAt: time } });
}

function checkVersion(row: StoredCase, expectedVersion: number) {
  if (row.version !== expectedVersion) throw staleCase();
}

async function lockAssignedProcessor(db: AuthDb, actor: IntakeActor, id: string) {
  const scoped = await lockScopedCase(db, actor, id, "PROCESSOR");
  await lockCaseAuthorization(db, actor, scoped.orgUnitId);
  await requireLiveCaseSession(db, actor);
  const row = await requireCase(db, actor, id, ["PROCESSOR"]);
  if (assigned(row, "PROCESSOR") !== actor.user.id || !await isEligiblePerson(db, row.orgUnitId, "PROCESSOR", actor.user.id)) {
    throw refused();
  }
  return row;
}

// Called by the dispatch command inside the transaction holding the case lock.
export async function recordNoticeDelivered(db: AuthDb, actor: IntakeActor, row: StoredCase,
  noticeId: string, attemptId: string, requestId: string,
) {
  if (row.status !== "NOTIFICATION_PENDING") throw invalidState();
  if (assigned(row, "PROCESSOR") !== actor.user.id) throw refused();
  const next = await updateCase(db, actor, row, "PROCESSOR", { status: "AWAITING_CONTACT" });
  await audit(db, actor, requestId, "PROCESSOR", "NOTICE_DISPATCH_SUCCESS", next, row, undefined, { noticeId, attemptId });
  return next;
}

async function reviewAuthority(db: AuthDb, actor: IntakeActor, row: StoredCase, action: "APPROVE_CASE" | "RETURN_FOR_VERIFICATION") {
  if (assigned(row, "APPROVER") !== actor.user.id) throw refused();
  return requireAuthority(await caseAuthority(db, actor.user.id, row.orgUnitId), action);
}

function commandReceipt(actor: IntakeActor, command: Extract<CaseReceiptCommand, "CREATE_CASE" | "APPROVE_CASE">, key: string, requestHash: string) {
  const identity = { actorId: actor.user.id, command, key };
  return {
    async replay(db: AuthDb) {
      const row = await db.caseCommandReceipt.findUnique({ where: { actorId_command_key: identity },
        select: { requestHash: true, resultVersion: true, case: { select: { id: true, caseNumber: true } } } });
      if (!row) return null;
      const current = await requireCase(db, actor, row.case.id, [command === "CREATE_CASE" ? "PROCESSOR" : "APPROVER"]);
      if (command === "APPROVE_CASE") await reviewAuthority(db, actor, current, command);
      if (row.requestHash !== requestHash) throw new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
      const status: CaseStatus = command === "CREATE_CASE" ? "NEW" : "NOTIFICATION_PENDING";
      return { ...row.case, status,
        version: row.resultVersion, replayed: true };
    },
    save(db: AuthDb, caseId: string, resultVersion: number) {
      return db.caseCommandReceipt.create({ data: { ...identity, requestHash, caseId, resultVersion }, select: { caseId: true } });
    },
  };
}

export function createCaseService(db: AuthDb, atomic: RunAuthTransaction) {
  async function create(actor: IntakeActor, eventId: string, expectedVersion: number, key: string, requestId: string) {
    const receipt = commandReceipt(actor, "CREATE_CASE", key, hash({ eventId, expectedVersion }));
    try {
      return await atomic(async (tx) => {
        await requireEvent(tx, actor, eventId, ["PROCESSOR"]);
        await lockCaseSource(tx, eventId);
        await lockWriteIdentity(tx, actor.id, actor.user.id);
        const event = await requireEvent(tx, actor, eventId, ["PROCESSOR"]);
        const replay = await receipt.replay(tx);
        if (replay) return replay;
        requireVersion(event, expectedVersion);
        if (await tx.violationCase.findUnique({ where: { eventId }, select: { id: true } })) throw alreadyCreated();
        const snapshot = await verifiedCaseSource(tx, event);
        if (!snapshot) throw business("Cần bản ghi đã xác minh hợp lệ để lập hồ sơ.");
        await eligiblePerson(tx, event.orgUnitId, "PROCESSOR", actor.user.id);
        const simple = getProjectProfile() === "v2";
        if (simple) {
          await requireV2Staff(tx, actor, event.orgUnitId);
          if (event.sourceType !== "SIMULATED" || event.createdById !== actor.user.id) throw refused();
          await eligiblePerson(tx, event.orgUnitId, "APPROVER", actor.user.id);
        }
        const unit = await tx.orgUnit.findUniqueOrThrow({ where: { id: event.orgUnitId }, select: { name: true } });
        const row = await tx.violationCase.create({ data: { ...snapshot, eventId, orgUnitId: event.orgUnitId, originUnitName: unit.name },
          select: { ...caseResult, orgUnitId: true, verificationRevision: true } });
        await addAssignment(tx, row.id, "PROCESSOR", actor.user.id, actor.user.id, "Tự giao xử lý khi lập hồ sơ.");
        if (simple) {
          await addAssignment(tx, row.id, "APPROVER", actor.user.id, actor.user.id, "Cán bộ phụ trách hồ sơ mô phỏng V2.");
          await tx.v2WorkflowCase.create({ data: { caseId: row.id, staffId: actor.user.id } });
        }
        await receipt.save(tx, row.id, row.version);
        await audit(tx, actor, requestId, "PROCESSOR", "CREATE_CASE", row, undefined, undefined,
          { PROCESSOR: actor.user.id, ...(simple && { APPROVER: actor.user.id, workflow: "V2" }),
            snapshot: auditFacts({ ...snapshot, eventId, originUnitName: unit.name }) });
        return { ...outcome(row), replayed: false };
      });
    } catch (error) {
      if (!uniqueConflict(error)) throw error;
      const replay = await receipt.replay(db);
      if (replay) return replay;
      throw alreadyCreated();
    }
  }

  async function transition(actor: IntakeActor, id: string, input: TransitionInput, key: string | undefined, requestId: string) {
    const simple = getProjectProfile() === "v2";
    if (simple && input.action === closeNoPenaltyAction) throw refused();
    if (simple && input.action === "APPROVE_CASE" && !key) {
      throw new IntakeError("INVALID_INPUT", "Thiếu mã gửi lại khi duyệt hồ sơ.");
    }
    if (input.action === "START_RESOLUTION") return recordProceeding(actor, id, input, key, requestId);
    if (input.action === closeNoPenaltyAction) return closeNoPenalty(actor, id, input, key, requestId);
    if (input.action === closeCompliedAction) {
      if (!key) throw new IntakeError("INVALID_INPUT", "Thiếu mã gửi lại cho thao tác đóng hồ sơ.");
      return writeCompliance(atomic, actor, { kind: closeCompliedAction, caseId: id, input }, key, requestId);
    }
    const submitting = input.action === "SUBMIT_REVIEW";
    const role = submitting ? "PROCESSOR" : "APPROVER";
    const receipt = key && input.action === "APPROVE_CASE"
      ? commandReceipt(actor, "APPROVE_CASE", key, hash({ id, expectedVersion: input.expectedVersion, reason: input.reason ?? null }))
      : undefined;
    try {
      return await atomic(async (tx) => {
        const row = await requireCase(tx, actor, id, [role]);
        if (simple && !await isV2Case(tx, id, actor.user.id)) throw refused();
        if (submitting && assigned(row, "PROCESSOR") !== actor.user.id) throw refused();
        const authority = input.action === "SUBMIT_REVIEW" ? undefined :
          await reviewAuthority(tx, actor, row, input.action);
        const replay = await receipt?.replay(tx);
        if (replay) return replay;
        checkVersion(row, input.expectedVersion);

        if (submitting) {
          if (row.status !== "NEW" && row.status !== "RETURNED_FOR_VERIFICATION") throw invalidState();
          const reviewer = assigned(row, "APPROVER");
          if (!reviewer) throw business("Cần giao người duyệt trước khi nộp hồ sơ.");
          await eligiblePerson(tx, row.orgUnitId, "APPROVER", reviewer);
          await lockCaseSource(tx, row.eventId);
          const event = await tx.cameraEvent.findUniqueOrThrow({ where: { id: row.eventId } });
          const snapshot = await verifiedCaseSource(tx, event);
          const returned = row.status === "RETURNED_FOR_VERIFICATION";
          if (!snapshot || (returned ? snapshot.verificationRevision <= row.verificationRevision :
            snapshot.verificationRevision !== row.verificationRevision)) {
            throw business(returned ? "Cần kết luận xác minh hợp lệ ở revision mới để nộp lại." : "Cần kết luận xác minh hợp lệ để nộp hồ sơ.");
          }
          const next = await updateCase(tx, actor, row, role, { ...(returned && snapshot), status: "PENDING_APPROVAL" });
          await audit(tx, actor, requestId, role, input.action, next, row, input.reason, returned
            ? { snapshot: auditFacts({ ...snapshot, eventId: row.eventId, originUnitName: row.originUnitName }) } : {});
          return { ...outcome(next), replayed: false };
        }

        if (row.status !== "PENDING_APPROVAL") throw invalidState();
        const status = input.action === "APPROVE_CASE" ? "NOTIFICATION_PENDING" : "RETURNED_FOR_VERIFICATION";
        const next = await updateCase(tx, actor, row, role, { status });
        await receipt?.save(tx, row.id, next.version);
        await audit(tx, actor, requestId, role, input.action, next, row, input.reason, { authorityProfileId: authority!.id });
        return { ...outcome(next), replayed: false };
      });
    } catch (error) {
      if (!receipt || (!uniqueConflict(error) && !(error instanceof IntakeError && error.code === "CONFLICT_VERSION"))) throw error;
      const replay = await receipt.replay(db);
      if (replay) return replay;
      throw error;
    }
  }

  function closeNoPenalty(actor: IntakeActor, id: string, input: CloseNoPenaltyInput, key: string | undefined, requestId: string) {
    if (!key) throw new IntakeError("INVALID_INPUT", "Thiếu mã gửi lại cho thao tác đóng hồ sơ.");
    const identity = { actorId: actor.user.id, command: closeNoPenaltyAction, key } as const;
    const requestHash = hash({ id, ...input });
    const keyReused = () => new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
    return atomic(async (tx) => {
      const scoped = await lockScopedCase(tx, actor, id, "APPROVER");
      await lockCaseAuthorization(tx, actor, scoped.orgUnitId, { approver: true });
      await requireLiveCaseSession(tx, actor);
      const row = await requireCase(tx, actor, id, ["APPROVER"]);
      const checkAuthority = async () =>
        requireAuthority(await caseAuthority(tx, actor.user.id, row.orgUnitId), closeNoPenaltyAction);
      const authority = await checkAuthority();
      const assignedApprover = assigned(row, "APPROVER") === actor.user.id;
      const finishedAssignment = row.status === "CLOSED_NO_PENALTY" && row.closedAt ?
        await tx.caseAssignment.findFirst({
          where: { caseId: id, duty: "APPROVER", assignedToId: actor.user.id, endedAt: row.closedAt },
          select: { id: true },
        }) : null;
      if (!assignedApprover && !finishedAssignment) throw refused();

      const saved = await tx.caseCommandReceipt.findUnique({
        where: { actorId_command_key: identity },
        select: { caseId: true, requestHash: true, resultVersion: true },
      });
      if (saved) {
        if (saved.caseId !== id || saved.requestHash !== requestHash) throw keyReused();
        if (!finishedAssignment || saved.resultVersion !== row.version) throw refused();
        await requireLiveCaseSession(tx, actor);
        await checkAuthority();
        return { ...outcome(row), replayed: true };
      }

      checkVersion(row, input.expectedVersion);
      if (row.status !== "UNDER_RESOLUTION") throw invalidState();
      await requireClosureContext(tx, id);
      const proposal = await latestClosureProposal(tx, id);
      if (!proposal || proposal.id !== input.proposalId) throw business(latestProposalRequired);
      if (proposal.recordedById === actor.user.id) throw new IntakeError("FORBIDDEN", selfApprovalBlocked);
      const evidence = proposal.basisCode === noPenaltyBasis && proposal.evidenceId ?
        await closureEvidence(tx, row, proposal.evidenceId) : null;
      if (!evidence) throw business(proposalEvidenceRequired);
      const closedAt = new Date();
      await withdrawPublicationOnClose(tx, row, actor, closedAt, requestId, authority.id);
      const next = await updateCase(tx, actor, row, "APPROVER", {
        status: "CLOSED_NO_PENALTY", closedAt, closureReason: input.reason,
      });
      const ended = await tx.caseAssignment.updateMany({ where: { caseId: id, endedAt: null }, data: { endedAt: closedAt } });
      if (ended.count !== row.assignments.length) throw staleCase();
      const receipt = await tx.caseCommandReceipt.createMany({
        data: { ...identity, requestHash, caseId: id, resultVersion: next.version, resultStatus: next.status },
        skipDuplicates: true,
      });
      if (receipt.count !== 1) throw keyReused();
      await audit(tx, actor, requestId, "APPROVER", closeNoPenaltyAction, next, row, input.reason, {
        proposalId: proposal.id, proposerId: proposal.recordedById, basisCode: noPenaltyBasis,
        evidenceId: evidence.id, evidenceRevision: evidence.revision, authorityProfileId: authority.id,
        closedAt: closedAt.toISOString(), endedAssignmentIds: row.assignments.map(({ id }) => id),
      });
      await requireLiveCaseSession(tx, actor);
      await checkAuthority();
      return { ...outcome(next), replayed: false };
    });
  }

  function recordProceeding(actor: IntakeActor, id: string, input: StartResolutionInput | ProcedureDraftInput | NoPenaltyProposalInput,
    key: string | undefined, requestId: string,
  ) {
    if (!key) throw new IntakeError("INVALID_INPUT", "Thiếu mã gửi lại cho thao tác ghi nhận.");
    const isContact = "contact" in input;
    const kind = isContact ? "CONTACT" : "kind" in input ? input.kind : "PROCEDURE_DRAFT";
    if (getProjectProfile() === "v2" && !isContact) throw refused();
    const receipt = proceedingReceipt(actor.user.id, kind, key, id, hash({ id, input }));
    return atomic(async (tx) => {
      const row = await lockAssignedProcessor(tx, actor, id);
      const replay = await receipt.replay(tx);
      if (replay) return { ...outcome(row), status: "UNDER_RESOLUTION" as const, version: replay.resultVersion,
        recordId: replay.recordId, replayed: true };
      checkVersion(row, input.expectedVersion);
      if (row.status !== (isContact ? "AWAITING_CONTACT" : "UNDER_RESOLUTION")) throw invalidState();
      let record: { id: string };
      let deliveryAttemptId: string | null = null;
      let proposalSnapshot: Prisma.InputJsonObject = {};
      if (isContact) {
        deliveryAttemptId = await successfulDelivery(tx, id);
        if (!deliveryAttemptId) throw business(deliveryRequired);
        record = await appendProceeding(tx, id, actor.user.id, { contact: input.contact, deliveryAttemptId });
      } else if ("kind" in input) {
        if (!await closureContact(tx, id)) throw business(deliveryRequired);
        const evidence = await closureEvidence(tx, row, input.evidenceId);
        if (!evidence) throw business(proposalEvidenceRequired);
        record = await tx.proceedingRecord.create({ data: {
          caseId: id, kind, referenceMock: "DEMO-NO-PENALTY", recordedById: actor.user.id,
          recordedAt: new Date(), basisCode: input.basisCode, proposalReason: input.reason, evidenceId: evidence.id,
          proposalVersion: row.version + 1,
        }, select: { id: true } });
        proposalSnapshot = { basisCode: input.basisCode, evidenceId: evidence.id, evidenceRevision: evidence.revision };
      } else {
        record = await appendProceeding(tx, id, actor.user.id, { procedureCode: input.procedureCode, referenceMock: input.referenceMock });
      }
      const next = await updateCase(tx, actor, row, "PROCESSOR", isContact ? { status: "UNDER_RESOLUTION" } : {});
      await receipt.save(tx, record.id, next.version);
      const action = isContact ? "START_RESOLUTION" : "kind" in input ? "PROPOSE_NO_PENALTY" : "CREATE_PROCEDURE_DRAFT";
      await audit(tx, actor, requestId, "PROCESSOR", action, next, row, "kind" in input ? input.reason : undefined,
        { recordId: record.id, kind, ...proposalSnapshot, ...(deliveryAttemptId && { deliveryAttemptId }) });
      if ("kind" in input) await requireLiveCaseSession(tx, actor);
      return { ...outcome(next), recordId: record.id, replayed: false };
    });
  }

  function writeInternalDraft(actor: IntakeActor, id: string,
    command: { input: InternalDraftInput } | { recordId: string; input: EditInternalDraftInput },
    key: string, requestId: string,
  ) {
    const { input } = command;
    const receipt = proceedingReceipt(actor.user.id, "PROCEDURE_DRAFT", key, id, hash({ id, internalDraft: command }));
    return atomic(async (tx) => {
      const row = await lockAssignedProcessor(tx, actor, id);
      const previous = "recordId" in command ? await findInternalDraft(tx, id, command.recordId) : null;
      const saved = await receipt.replay(tx);
      if (saved) {
        const { revision } = await tx.procedureDraftRevision.findUniqueOrThrow({
          where: { recordId_caseVersion: { recordId: saved.recordId, caseVersion: saved.resultVersion } },
          select: { revision: true },
        });
        return { ...outcome(row), status: "UNDER_RESOLUTION" as const, version: saved.resultVersion,
          recordId: saved.recordId, draftRevision: revision, replayed: true };
      }
      checkVersion(row, input.expectedVersion);
      if (row.status !== "UNDER_RESOLUTION") throw invalidState();
      if (!await closureContact(tx, id)) throw business(deliveryRequired);

      if (getProjectProfile() === "v2" && !previous &&
          await tx.proceedingRecord.count({ where: { caseId: id, kind: "PROCEDURE_DRAFT" } })) {
        throw business("Hồ sơ đã có biên bản mô phỏng.");
      }
      if (previous && await tx.procedureDraftConfirmation.findUnique({
        where: { recordId: previous.id }, select: { recordId: true },
      })) throw new IntakeError("INVALID_TRANSITION", confirmedDraftBlock);
      if (previous && "expectedRevision" in input && previous.revision !== input.expectedRevision) {
        throw new IntakeError("CONFLICT_VERSION", "Bản nháp đã thay đổi. Vui lòng tải lại.");
      }
      if (!await intactCaseEvidence(tx, row, input.evidenceIds)) throw business(proposalEvidenceRequired);
      const record = "recordId" in command ? { id: command.recordId } :
        await appendProceeding(tx, id, actor.user.id, command.input);
      const next = await updateCase(tx, actor, row, "PROCESSOR");
      const revision = (previous?.revision ?? 0) + 1;
      const draft = await appendInternalDraft(tx, record.id, revision, next.version, actor.user.id, input);
      await receipt.save(tx, record.id, next.version);
      await audit(tx, actor, requestId, "PROCESSOR", previous ? "EDIT_INTERNAL_PROCEDURE_DRAFT" : "CREATE_INTERNAL_PROCEDURE_DRAFT",
        next, row, undefined, { recordId: record.id, draftRevision: revision, previousDraftRevision: previous?.revision ?? null,
          basisStatus: draft.basisStatus, evidenceCount: input.evidenceIds.length });
      await requireLiveCaseSession(tx, actor);
      return { ...outcome(next), recordId: record.id, draftRevision: revision, replayed: false };
    });
  }

  function confirmInternalDraft(actor: IntakeActor, id: string, recordId: string,
    input: ConfirmInternalDraftInput, key: string, requestId: string,
  ) {
    const receipt = proceedingReceipt(actor.user.id, "PROCEDURE_DRAFT", key, id, hash({ id, confirmation: { recordId, input } }));
    return atomic(async (tx) => {
      const row = await lockAssignedProcessor(tx, actor, id);
      const draft = await findInternalDraft(tx, id, recordId);
      const saved = await receipt.replay(tx);
      const result = (version: number, revision: number, confirmedAt: Date, replayed: boolean) => ({
        ...outcome(row), status: "UNDER_RESOLUTION" as const, version, recordId, draftRevision: revision,
        proceedingStatus: "CONFIRMED" as const, confirmedAt, replayed,
      });
      const existing = await tx.procedureDraftConfirmation.findUnique({
        where: { recordId }, select: { revision: true, confirmedAt: true },
      });
      if (saved && existing) return result(saved.resultVersion, existing.revision, existing.confirmedAt, true);
      if (existing) throw new IntakeError("INVALID_TRANSITION", confirmedDraftBlock);
      checkVersion(row, input.expectedVersion);
      if (row.status !== "UNDER_RESOLUTION") throw invalidState();
      if (draft.revision !== input.expectedRevision) {
        throw new IntakeError("CONFLICT_VERSION", "Bản nháp đã thay đổi. Vui lòng tải lại.");
      }
      const contact = await confirmationContact(tx, id);
      if (!contact) throw business(deliveryRequired);
      const evidenceLinks = await tx.procedureDraftEvidence.findMany({
        where: { recordId, revision: draft.revision }, select: { evidenceId: true },
      });
      if (!evidenceLinks.length || !await intactCaseEvidence(tx, row, evidenceLinks.map(({ evidenceId }) => evidenceId))) {
        throw business(confirmationEvidenceRequired);
      }
      const preparer = await tx.user.findUniqueOrThrow({
        where: { id: actor.user.id }, select: { displayNameMock: true },
      });
      const confirmedAt = new Date();
      const next = await updateCase(tx, actor, row, "PROCESSOR");
      await tx.procedureDraftConfirmation.create({ data: {
        recordId, revision: draft.revision, confirmedById: actor.user.id, confirmedAt,
        snapshot: confirmationSnapshot(row, input, preparer.displayNameMock),
      } });
      await receipt.save(tx, recordId, next.version);
      await audit(tx, actor, requestId, "PROCESSOR", "CONFIRM_INTERNAL_PROCEDURE_DRAFT", next, row, undefined, {
        recordId, draftRevision: draft.revision, contactId: contact.id, evidenceCount: evidenceLinks.length, simulated: true,
      });
      await requireLiveCaseSession(tx, actor);
      return result(next.version, draft.revision, confirmedAt, false);
    });
  }

  function assign(actor: IntakeActor, id: string, input: AssignmentInput, requestId: string) {
    return atomic(async (tx) => {
      const row = await requireCase(tx, actor, id, ["APPROVER"]);
      const authority = requireAuthority(await caseAuthority(tx, actor.user.id, row.orgUnitId), "ASSIGN_CASE");
      checkVersion(row, input.expectedVersion);
      if (!assignable(row.status)) throw invalidState();
      const { assignedToId, duty, reason } = input;
      if (assigned(row, duty) === assignedToId) throw business("Nhân sự đã được giao nhiệm vụ này.");
      await eligiblePerson(tx, row.orgUnitId, duty, assignedToId);
      const next = await updateCase(tx, actor, row, "APPROVER");
      const time = new Date();
      await tx.caseAssignment.updateMany({ where: { caseId: id, duty, endedAt: null }, data: { endedAt: time } });
      const assignment = await addAssignment(tx, id, duty, assignedToId, actor.user.id, reason, time);
      await audit(tx, actor, requestId, "APPROVER", "ASSIGN_CASE", next, row, reason,
        { assignmentId: assignment.id, duty, assignedToId, authorityProfileId: authority.id });
      return outcome(next);
    });
  }

  function recoverProcessor(actor: IntakeActor, id: string, input: RecoveryInput, key: string, requestId: string) {
    const identity = { actorId: actor.user.id, command: recoveryAction, key } as const;
    const requestHash = hash({ id, ...input });
    const keyReused = () => new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
    return atomic(async (tx) => {
      const scoped = await lockScopedCase(tx, actor, id, "APPROVER");
      const oldProcessorId = assigned(scoped, "PROCESSOR");
      const locked = await lockCaseAuthorization(tx, actor, scoped.orgUnitId, {
        recovery: { oldProcessorId, replacementId: input.assignedToId },
      });
      await requireLiveCaseSession(tx, actor);
      const row = await requireCase(tx, actor, id, ["APPROVER"]);
      const checkAuthority = async () => requireAuthority(await caseAuthority(tx, actor.user.id, row.orgUnitId), recoveryAction);
      const authority = await checkAuthority();

      const saved = await tx.caseCommandReceipt.findUnique({
        where: { actorId_command_key: identity },
        select: { caseId: true, requestHash: true, resultVersion: true, resultStatus: true },
      });
      if (saved) {
        if (saved.caseId !== id || saved.requestHash !== requestHash) throw keyReused();
        if (!saved.resultStatus) throw new Error("Missing recovery receipt snapshot");
        await requireLiveCaseSession(tx, actor);
        await checkAuthority();
        return { ...outcome(row), status: saved.resultStatus, version: saved.resultVersion, replayed: true };
      }

      checkVersion(row, input.expectedVersion);
      if (!recoverable(row.status)) throw invalidState();
      const previous = row.assignments.find((assignment) => assignment.duty === "PROCESSOR");
      if (!previous) throw business("Hồ sơ không có phân công xử lý đang mở để khôi phục.");
      if (previous.assignedToId !== oldProcessorId) throw staleCase();
      if (await isEligiblePerson(tx, row.orgUnitId, "PROCESSOR", previous.assignedToId)) {
        throw business("Người được giao xử lý vẫn đủ điều kiện.");
      }
      if (input.assignedToId === actor.user.id) throw refused();
      if (!locked.some((user) => user.id === input.assignedToId)) {
        throw business("Nhân sự được chọn phải đang hoạt động và có vai trò phù hợp trong đơn vị nhận.");
      }
      await eligiblePerson(tx, row.orgUnitId, "PROCESSOR", input.assignedToId);

      const time = new Date();
      const ended = await tx.caseAssignment.updateMany({
        where: { id: previous.id, caseId: id, duty: "PROCESSOR", endedAt: null }, data: { endedAt: time },
      });
      if (ended.count !== 1) throw staleCase();
      const assignment = await addAssignment(tx, id, "PROCESSOR", input.assignedToId, actor.user.id, input.reason, time);
      const next = await updateCase(tx, actor, row, "APPROVER");
      const receipt = await tx.caseCommandReceipt.createMany({
        data: { ...identity, caseId: id, requestHash, resultVersion: next.version, resultStatus: next.status },
        skipDuplicates: true,
      });
      if (receipt.count !== 1) throw keyReused();
      await audit(tx, actor, requestId, "APPROVER", recoveryAction, next, row, input.reason, {
        duty: "PROCESSOR", previousAssignmentId: previous.id, assignmentId: assignment.id,
        assignedToId: input.assignedToId, authorityProfileId: authority.id,
      });
      await requireLiveCaseSession(tx, actor);
      await checkAuthority();
      return { ...outcome(next), replayed: false };
    });
  }

  function transfer(actor: IntakeActor, id: string, input: TransferInput, requestId: string) {
    return atomic(async (tx) => {
      await requireCase(tx, actor, id, ["APPROVER"]);
      await lockCase(tx, id);
      const row = await requireCase(tx, actor, id, ["APPROVER"]);
      const authority = requireAuthority(await caseAuthority(tx, actor.user.id, row.orgUnitId), input.type);
      checkVersion(row, input.expectedVersion);
      if (!transferable(row.status)) throw invalidState();
      if (row.status === "NOTIFICATION_PENDING" && await activeNotice(tx, id)) throw business(activeNoticeTransferBlock);
      const time = new Date();
      const internal = input.type === "INTERNAL_TRANSFER";
      if (internal) {
        if (input.toUnitId === row.orgUnitId || !authority.internalTargetUnitIds?.includes(input.toUnitId)) {
          throw business("Đơn vị đích phải khác đơn vị hiện tại và thuộc phạm vi chuyển hồ sơ mô phỏng.");
        }
        await eligiblePerson(tx, input.toUnitId, "PROCESSOR", input.processorId);
        if (input.approverId) await eligiblePerson(tx, input.toUnitId, "APPROVER", input.approverId);
      } else if (!authority.externalTargets?.includes(input.externalTargetLabelMock)) {
        throw business("Chọn một đầu mối bàn giao đã cấu hình trong phạm vi mô phỏng.");
      }
      const next = await updateCase(tx, actor, row, "APPROVER", internal ? { orgUnitId: input.toUnitId } :
        { status: "TRANSFERRED", closedAt: time, closureReason: input.reason });
      await tx.caseAssignment.updateMany({ where: { caseId: id, endedAt: null }, data: { endedAt: time } });
      if (internal) {
        await addAssignment(tx, id, "PROCESSOR", input.processorId, actor.user.id, input.reason, time);
        if (input.approverId) await addAssignment(tx, id, "APPROVER", input.approverId, actor.user.id, input.reason, time);
      }
      const transfer = await tx.caseTransfer.create({ data: {
        caseId: id, fromUnitId: row.orgUnitId, approvedById: actor.user.id, type: input.type, reason: input.reason, occurredAt: time,
        ...(internal ? { toUnitId: input.toUnitId } : { externalTargetLabelMock: input.externalTargetLabelMock }),
      } });
      await audit(tx, actor, requestId, "APPROVER", input.type, next, row, input.reason,
        { transferId: transfer.id, authorityProfileId: authority.id });
      return outcome(next);
    });
  }

  return { create, transition, assign, recoverProcessor, transfer, recordProceeding, writeInternalDraft, confirmInternalDraft };
}
