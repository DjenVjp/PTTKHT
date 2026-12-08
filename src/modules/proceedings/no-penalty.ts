import type { AuthDb } from "../auth/repository";
import { business, type StoredCase } from "../cases/policy";
import { intactCaseEvidence } from "./case-evidence";
import { deliveryRequired } from "./contract";

export const proposalEvidenceRequired = "Cần chứng cứ còn nguyên vẹn thuộc phiên bản xác minh của hồ sơ này.";
export const latestProposalRequired = "Chỉ có thể duyệt đề xuất đóng hồ sơ mới nhất.";
export const decisionPreventsClosure = "Hồ sơ còn quyết định cần xử lý. Chưa thể đóng không xử phạt.";
export const selfApprovalBlocked = "Người đề xuất không được tự duyệt đóng hồ sơ.";

export async function closureEvidence(db: AuthDb, row: StoredCase, id: string) {
  return (await intactCaseEvidence(db, row, [id]))?.[0] ?? null;
}

export function closureContact(db: AuthDb, caseId: string) {
  return db.proceedingRecord.findFirst({ where: { caseId, kind: "CONTACT" }, select: { id: true } });
}

export function latestClosureProposal(db: AuthDb, caseId: string) {
  return db.proceedingRecord.findFirst({
    where: { caseId, kind: "NO_PENALTY_PROPOSAL" },
    orderBy: { proposalVersion: "desc" },
    select: { id: true, basisCode: true, proposalReason: true, recordedById: true, evidenceId: true,
      evidence: { select: { revision: true } } },
  });
}

export async function requireClosureContext(db: AuthDb, caseId: string) {
  if (await closureDecision(db, caseId)) throw business(decisionPreventsClosure);
  if (!await closureContact(db, caseId)) throw business(deliveryRequired);
}

export function closureDecision(db: AuthDb, caseId: string) {
  return db.sanctionDecision.findFirst({
    where: { caseId, NOT: { status: "WITHDRAWN", currentRevision: { not: null }, withdrawnAt: { not: null } } },
    select: { id: true },
  });
}
