import type { AuthDb } from "../auth/repository";
import { closeNoPenaltyAction } from "../cases/contract";
import { assigned, authorityAllows, caseAuthority, isEligiblePerson, requireCase, staleCase } from "../cases/policy";
import { eventReaders, orgScope, type IntakeActor } from "../intake/repository";
import { getProjectProfile } from "../../shared/project-profile";
import { demoDecisionEnabled } from "./decision-demo-context";
import { successfulDelivery } from "../notifications/activity";
import { caseEvidenceOptions } from "./case-evidence";
import { confirmationContact, confirmationEvidenceRequired, confirmedDraftBlock, proceedingCaseFacts,
  type confirmationSnapshot } from "./confirmations";
import { decisionBlocked, deliveryRequired } from "./contract";
import { findInternalDraft } from "./drafts";
import { closureContact, closureDecision, closureEvidence, decisionPreventsClosure,
  latestClosureProposal, proposalEvidenceRequired, selfApprovalBlocked } from "./no-penalty";

export const proceedingReaders = ["VERIFIER", "PROCESSOR", "APPROVER"] as const;

export async function listProceedings(db: AuthDb, actor: IntakeActor, caseId: string, page: number) {
  const readers = [...proceedingReaders];
  const row = await requireCase(db, actor, caseId, readers, { allowUnitRead: true });
  const canProcess = assigned(row, "PROCESSOR") === actor.user.id &&
    await isEligiblePerson(db, row.orgUnitId, "PROCESSOR", actor.user.id);
  const v2 = getProjectProfile() === "v2";
  const limit = 20;
  const resolving = row.status === "UNDER_RESOLUTION";
  const assignedApprover = assigned(row, "APPROVER") === actor.user.id;
  const [records, delivery, latest, contact, existingDecision, evidence, authority, visibleEvent] = await Promise.all([
    db.proceedingRecord.findMany({
      where: { caseId, case: { orgUnit: orgScope(actor, readers) } },
      orderBy: [{ recordedAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit + 1,
      select: { id: true, kind: true, sourceType: true, referenceMock: true, contactChannel: true, contactOutcome: true,
        procedureCode: true, basisCode: true, proposalReason: true, evidence: { select: { id: true, revision: true } },
        recordedAt: true, recordedBy: { select: { displayNameMock: true } },
        draftRevisions: { orderBy: { revision: "desc" }, take: 1,
          select: { revision: true, confirmations: { select: { revision: true } } } } },
    }),
    row.status === "AWAITING_CONTACT" && canProcess ? successfulDelivery(db, caseId) : null,
    resolving || row.status === "CLOSED_NO_PENALTY" ? latestClosureProposal(db, caseId) : null,
    resolving && (canProcess || assignedApprover) ? closureContact(db, caseId) : null,
    resolving && assignedApprover ? closureDecision(db, caseId) : null,
    resolving && canProcess ? caseEvidenceOptions(db, row) : [],
    resolving && assignedApprover ? caseAuthority(db, actor.user.id, row.orgUnitId) : null,
    resolving || row.status === "CLOSED_NO_PENALTY" ? db.cameraEvent.findFirst({
      where: { id: row.eventId, orgUnit: orgScope(actor, eventReaders) }, select: { id: true },
    }) : null,
  ]);
  const canClose = authorityAllows(authority, closeNoPenaltyAction);
  const evidenceIntact = canClose && !existingDecision && contact && latest?.evidenceId && latest.recordedById !== actor.user.id ?
    Boolean(await closureEvidence(db, row, latest.evidenceId)) : false;
  if ((await requireCase(db, actor, caseId, readers, { allowUnitRead: true })).version !== row.version) throw staleCase();
  const accessBlock = canProcess ? null : "Chỉ người được giao xử lý hồ sơ mới có thể ghi nhận.";
  const resolutionBlock = row.status === "CLOSED_NO_PENALTY" ? "Hồ sơ đã kết thúc không xử phạt và chỉ có thể xem." :
    resolving ? null : "Chỉ thao tác khi hồ sơ đang giải quyết.";
  const proposalBlock = resolutionBlock ?? accessBlock ?? (!contact ? deliveryRequired : evidence.length ? null : proposalEvidenceRequired);
  const closeBlock = resolutionBlock ?? (!canClose ? "Cần người được giao duyệt có thẩm quyền mô phỏng đóng hồ sơ." :
    existingDecision ? decisionPreventsClosure : !contact ? deliveryRequired : !latest ? "Chưa có đề xuất đóng hồ sơ." :
    latest.recordedById === actor.user.id ? selfApprovalBlocked : !evidenceIntact ? proposalEvidenceRequired : null);
  const proposal = latest && { id: latest.id, basisCode: latest.basisCode, reason: latest.proposalReason,
    evidenceId: latest.evidenceId, evidenceRevision: latest.evidence?.revision ?? null };
  return {
    data: records.slice(0, limit).map(({ draftRevisions, ...record }) => ({
      ...record,
      draftRevisions: draftRevisions.map(({ revision, confirmations }) => ({
        revision, ...(confirmations.length > 0 && { confirmed: true }),
      })),
    })), page: { number: page, hasMore: records.length > limit },
    meta: {
      caseVersion: row.version,
      startBlock: accessBlock ?? (row.status !== "AWAITING_CONTACT" ? "Hồ sơ phải ở trạng thái chờ liên hệ giải quyết." :
        delivery ? null : deliveryRequired),
      draftBlock: accessBlock ?? (!resolving ? "Cần bắt đầu giải quyết trước khi lưu nháp." :
        contact ? null : "Cần ghi nhận liên hệ trước khi lưu nháp."),
      ...(v2 && { createDraftBlock: page > 1 || records.some(({ kind }) => kind === "PROCEDURE_DRAFT") ?
        "Hồ sơ đã có biên bản. Mở biên bản trong lịch sử giải quyết." : null }),
      issueBlock: await demoDecisionEnabled(db, caseId) ? null :
        { code: "LEGAL_RULE_UNVERIFIED", message: decisionBlocked },
      noPenalty: { proposalBlock, closeBlock, evidence, proposal, canReadEvidence: Boolean(visibleEvent),
        closed: row.status === "CLOSED_NO_PENALTY" },
    },
  };
}

const draftRevisionSelect = {
  revision: true, content: true, workDetails: true, notes: true, basisSource: true, basisStatus: true, savedAt: true,
  savedBy: { select: { displayNameMock: true } },
  evidence: { orderBy: { evidence: { revision: "desc" as const } }, select: { evidence: { select: {
    id: true, revision: true, capturedAt: true,
  } } } },
} as const;

export async function readInternalDraft(db: AuthDb, actor: IntakeActor, caseId: string, recordId: string, before?: number) {
  const readers = [...proceedingReaders];
  const row = await requireCase(db, actor, caseId, readers, { allowUnitRead: true });
  const record = await findInternalDraft(db, caseId, recordId);
  const canProcess = row.status === "UNDER_RESOLUTION" && assigned(row, "PROCESSOR") === actor.user.id &&
    await isEligiblePerson(db, row.orgUnitId, "PROCESSOR", actor.user.id);
  const limit = 10;
  const [current, history, visibleEvent, confirmed, contact, unit] = await Promise.all([
    db.procedureDraftRevision.findUniqueOrThrow({
      where: { recordId_revision: { recordId, revision: record.revision } }, select: draftRevisionSelect,
    }),
    db.procedureDraftRevision.findMany({
      where: { recordId, revision: { lt: Math.min(before ?? record.revision, record.revision) } },
      orderBy: { revision: "desc" }, take: limit + 1, select: draftRevisionSelect,
    }),
    db.cameraEvent.findFirst({ where: { id: row.eventId, orgUnit: orgScope(actor, eventReaders) }, select: { id: true } }),
    db.procedureDraftConfirmation.findUnique({
      where: { recordId }, select: { revision: true, confirmedAt: true, snapshot: true },
    }),
    canProcess ? confirmationContact(db, caseId) : null,
    canProcess ? db.orgUnit.findUniqueOrThrow({ where: { id: row.orgUnitId }, select: { name: true } }) : null,
  ]);
  if ((await requireCase(db, actor, caseId, readers, { allowUnitRead: true })).version !== row.version) throw staleCase();
  const confirmation = confirmed && { ...confirmed, snapshot: confirmed.snapshot as ReturnType<typeof confirmationSnapshot> };
  return {
    data: { ...record, status: confirmation ? "CONFIRMED" as const : "DRAFT" as const,
      current, history: history.slice(0, limit), ...(confirmation && { confirmation }) },
    meta: { caseVersion: row.version, canReadEvidence: Boolean(visibleEvent),
      nextBefore: history.length > limit ? history[limit - 1].revision : null,
      ...(unit && {
        confirmation: {
          block: confirmation ? confirmedDraftBlock : !contact ? deliveryRequired :
            current.evidence.length === 0 ? confirmationEvidenceRequired : null,
          caseFacts: proceedingCaseFacts(row),
          suggestedLocation: "Trụ sở " + unit.name,
        },
      }) },
  };
}
