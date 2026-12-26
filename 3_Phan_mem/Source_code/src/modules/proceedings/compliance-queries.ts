import type { AuthDb } from "../auth/repository";
import { requireLiveCaseSession } from "../cases/authorization-lock";
import { authorityAllows, caseAuthority, requireCase, staleCase } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { refused, roleInUnit, type IntakeActor } from "../intake/repository";
import { getProjectProfile } from "../../shared/project-profile";
import { requireV2Staff } from "../v2/scope";
import { complianceAssignee, complianceDecision, complianceEnabled, hasPublishedEdition, publishedComplianceBlock } from "./compliance-context";
import { demoDecisionSelect } from "./decision-demo-context";

const readers = ["PROCESSOR", "APPROVER"] as const;
const displayName = { select: { displayNameMock: true } } as const;

export async function readCompliance(db: AuthDb, actor: IntakeActor, caseId: string, before?: number) {
  const v2 = getProjectProfile() === "v2";
  const row = await requireCase(db, actor, caseId, [...readers], { allowUnitRead: v2 });
  const [processor, approver] = await Promise.all(readers.map((role) => complianceAssignee(db, actor, row, role, true)));
  const unitReadOnly = v2 && !processor && !approver &&
    actor.user.orgUnit.id === row.orgUnitId && Boolean(roleInUnit(actor, row.orgUnitId, [...readers]));
  if (!processor && !approver && !unitReadOnly) throw refused();
  if (v2) await requireV2Staff(db, actor, row.orgUnitId);
  if (!await complianceEnabled(db, row, unitReadOnly ? undefined : actor.user.id)) return { data: null, block: null };
  if (row.status !== "AWAITING_COMPLIANCE" && row.status !== "CLOSED_COMPLIED") return { data: null, block: null };

  const decision = await db.sanctionDecision.findFirst({ where: { caseId, status: "ISSUED" }, select: demoDecisionSelect });
  if (!decision) return { data: null, block: "Chưa có quyết định mô phỏng đã ban hành." };

  let details;
  try {
    details = complianceDecision(row, decision);
  } catch (error) {
    if (!(error instanceof IntakeError)) throw error;
    return { data: null, block: error.message };
  }
  const limit = 10;
  const [latest, history, authority] = await Promise.all([
    db.complianceRecord.findFirst({ where: { decisionId: decision.id }, orderBy: { revision: "desc" },
      select: { id: true, revision: true, recordedById: true, review: { select: { outcome: true } } } }),
    db.complianceRecord.findMany({
      where: { decisionId: decision.id, ...(before && { revision: { lt: before } }) },
      orderBy: { revision: "desc" }, take: limit + 1,
      select: { id: true, revision: true, receiptCode: true, paidAmount: true, paidAt: true, notes: true, recordedAt: true,
        recordedBy: displayName, review: { select: { outcome: true, reason: true, reviewedAt: true, reviewedBy: displayName } } },
    }),
    approver && row.status === "AWAITING_COMPLIANCE" ? caseAuthority(db, actor.user.id, row.orgUnitId) : null,
  ]);
  const open = row.status === "AWAITING_COMPLIANCE";
  const canApprove = authorityAllows(authority, "ISSUE_DECISION");
  const verified = latest?.review?.outcome === "VERIFIED";
  const closeBlock = canApprove && verified && await hasPublishedEdition(db, caseId) ? publishedComplianceBlock : null;
  await requireLiveCaseSession(db, actor);
  const current = await requireCase(db, actor, caseId, [...readers], { allowUnitRead: v2 });
  if (current.version !== row.version) throw staleCase();
  const stillUnitReadOnly = v2 && !processor && !approver &&
    actor.user.orgUnit.id === current.orgUnitId && Boolean(roleInUnit(actor, current.orgUnitId, [...readers]));
  if (!stillUnitReadOnly &&
      (!processor || !await complianceAssignee(db, actor, current, "PROCESSOR", true)) &&
      (!approver || !await complianceAssignee(db, actor, current, "APPROVER", true))) throw refused();

  return { data: {
    decision: { ...details, id: decision.id, version: decision.version }, closedAt: row.closedAt, caseVersion: row.version,
    latest: latest && { id: latest.id, revision: latest.revision, status: latest.review?.outcome ?? "RECORDED" as const },
    records: history.slice(0, limit).map((record) => ({ ...record, status: record.review?.outcome ?? "RECORDED" as const })),
    nextBefore: history.length > limit ? history[limit - 1].revision : null,
    canRecord: open && processor && !verified && (!v2 || !latest),
    canReview: open && canApprove && Boolean(latest && !latest.review && latest.recordedById !== actor.user.id),
    canClose: open && canApprove && verified && !closeBlock,
    closeBlock,
  }, block: null };
}
