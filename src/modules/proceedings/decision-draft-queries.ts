import { getProjectProfile } from "../../shared/project-profile";
import type { Prisma } from "../../../.local/prisma-client/client";
import type { AuthDb } from "../auth/repository";
import { assigned, authorityAllows, caseAuthority, isEligiblePerson, requireCase } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { missing, orgScope, refused, roleInUnit, type IntakeActor } from "../intake/repository";
import { caseEvidenceOptions } from "./case-evidence";
import { demoDecisionEnabled, demoDecisionSelect, demoIssueContext, v2DecisionEligible, type DemoDeliverySnapshot, type DemoIssueContext, type DemoIssuedSnapshot } from "./decision-demo-context";
import { activeDecisionBlock, decisionAssigneeScope, decisionCaseBlock } from "./decision-draft-service";
import { closureContact, closureDecision } from "./no-penalty";

const readers = ["PROCESSOR", "APPROVER"] as const;
const displayName = { select: { displayNameMock: true } } as const;
const summary = {
  id: true, status: true, version: true, currentRevision: true, createdAt: true, submittedRevision: true,
  submittedAt: true, withdrawnAt: true,
} as const;
const revision = {
  revision: true, content: true, notes: true, savedBy: displayName, savedAt: true,
  proceedingRevision: true, proceeding: { select: { record: { select: { id: true, referenceMock: true } } } },
  evidence: { orderBy: { evidence: { revision: "desc" as const } }, select: {
    evidence: { select: { id: true, revision: true, capturedAt: true } },
  } },
} as const;

export async function listDecisionDrafts(db: AuthDb, actor: IntakeActor, caseId: string, page = 1, sourcesPage = 1) {
  const v2 = getProjectProfile() === "v2";
  const row = await requireCase(db, actor, caseId, [...readers], { allowUnitRead: v2 });
  const canProcess = assigned(row, "PROCESSOR") === actor.user.id &&
    await isEligiblePerson(db, row.orgUnitId, "PROCESSOR", actor.user.id);
  const canReview = assigned(row, "APPROVER") === actor.user.id &&
    await isEligiblePerson(db, row.orgUnitId, "APPROVER", actor.user.id);
  const unitReadOnly = v2 && !canProcess && !canReview &&
    actor.user.orgUnit.id === row.orgUnitId && Boolean(roleInUnit(actor, row.orgUnitId, [...readers]));
  if (!canProcess && !canReview && !unitReadOnly) throw refused();
  const scope: Prisma.ViolationCaseWhereInput = unitReadOnly
    ? { orgUnitId: actor.user.orgUnit.id, orgUnit: orgScope(actor, [...readers]), sourceType: "SIMULATED" }
    : decisionAssigneeScope(actor, canProcess ? "PROCESSOR" : "APPROVER");
  const canWrite = canProcess && row.status === "UNDER_RESOLUTION" && Boolean(await closureContact(db, caseId));
  const caseScope = { id: caseId, ...scope };
  const limit = 20;
  const [decisions, active, sources, evidence, demoQa, basisEligible] = await Promise.all([
    db.sanctionDecision.findMany({
      where: {
        caseId,
        currentRevision: { not: null },
        case: scope,
        ...(!canProcess && { submittedRevision: { not: null } }),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit + 1,
      select: summary,
    }),
    canWrite ? closureDecision(db, caseId) : null,
    canWrite ? db.proceedingRecord.findMany({
      where: { case: caseScope, kind: "PROCEDURE_DRAFT", draftRevisions: { some: v2 ? { confirmations: { some: {} } } : {} } },
      orderBy: [{ recordedAt: "desc" }, { id: "desc" }], skip: (sourcesPage - 1) * limit, take: limit + 1,
      select: { id: true, referenceMock: true, draftRevisions: { orderBy: { revision: "desc" }, take: 1, select: { revision: true } } },
    }) : [],
    canWrite ? caseEvidenceOptions(db, row) : [],
    demoDecisionEnabled(db, caseId),
    v2 ? v2DecisionEligible(db, row) : Promise.resolve(true),
  ]);
  // Return the evidence options only while the processor still holds scoped access.
  if (!await db.violationCase.findFirst({ where: caseScope, select: { id: true } })) throw refused();
  const outsideBasisBlock = "Hành vi này chưa có biểu khung xử phạt tự động, chưa mở tạo quyết định trực tuyến.";
  return {
    data: decisions.slice(0, limit),
    page: { number: page, hasMore: decisions.length > limit },
    meta: {
      caseVersion: row.version, canProcess, canWrite, demoQa, basisEligible,
      createBlock: !canProcess ? null : !canWrite ? decisionCaseBlock : active ? activeDecisionBlock :
        v2 && !basisEligible ? outsideBasisBlock :
        v2 && !sources.length && sourcesPage === 1 ? "Hãy xác nhận biên bản trước khi tạo nháp quyết định." : null,
      sources: sources.slice(0, limit).map(({ id, referenceMock, draftRevisions }) =>
        ({ id, referenceMock, revision: draftRevisions[0].revision })),
      sourcesPage: { number: sourcesPage, hasMore: sources.length > limit },
      evidence,
    },
  };
}

export async function readDecisionDraft(db: AuthDb, actor: IntakeActor, id: string, before?: number) {
  const v2 = getProjectProfile() === "v2";
  const scope = {
    id, currentRevision: { not: null },
    OR: [
      { case: decisionAssigneeScope(actor, "PROCESSOR") },
      { case: decisionAssigneeScope(actor, "APPROVER"), submittedRevision: { not: null } },
      ...(v2 ? [{
        case: { orgUnitId: actor.user.orgUnit.id, orgUnit: orgScope(actor, [...readers]), sourceType: "SIMULATED" as const },
        submittedRevision: { not: null },
      }] : []),
    ],
  } satisfies Prisma.SanctionDecisionWhereInput;
  const decision = await db.sanctionDecision.findFirst({
    where: scope,
    select: {
      ...summary, caseId: true, current: { select: revision }, submittedBy: displayName,
      withdrawnBy: displayName, withdrawalReason: true, ...demoDecisionSelect,
    },
  });
  if (!decision?.currentRevision || !decision.current) throw missing();
  const limit = 10;
  const history = await db.sanctionDecisionRevision.findMany({
    where: { decision: scope, decisionId: id, revision: { lt: Math.min(before ?? decision.currentRevision, decision.currentRevision) } },
    orderBy: { revision: "desc" }, take: limit + 1, select: revision,
  });
  const { demoIssuance, submitted, sourceType, ...data } = decision;
  const issued = demoIssuance && {
    number: demoIssuance.number, issuedAt: demoIssuance.issuedAt,
    snapshot: demoIssuance.snapshot as unknown as DemoIssuedSnapshot,
    delivery: demoIssuance.delivery && { receivedAt: demoIssuance.delivery.receivedAt,
      snapshot: demoIssuance.delivery.snapshot as unknown as DemoDeliverySnapshot },
  };
  let preview: DemoIssueContext | null = null;
  let issueBlock: string | null = null;
  let canDeliver = false;
  let caseVersion: number | null = null;
  if (await demoDecisionEnabled(db, decision.caseId)) {
    const row = await requireCase(db, actor, decision.caseId, [...readers], { allowUnitRead: v2 });
    caseVersion = row.version;
    const authority = assigned(row, "APPROVER") === actor.user.id &&
      await isEligiblePerson(db, row.orgUnitId, "APPROVER", actor.user.id) ? await caseAuthority(db, actor.user.id, row.orgUnitId) : null;
    const eligible = authorityAllows(authority, "ISSUE_DECISION");
    if (decision.status === "PENDING_APPROVAL") {
      if (row.status !== "UNDER_RESOLUTION") issueBlock = decisionCaseBlock;
      else {
        if (!eligible) issueBlock = "Cần người được giao duyệt có thẩm quyền ban hành quyết định mô phỏng.";
        try {
          preview = await demoIssueContext(db, row, { ...data, demoIssuance, submitted, sourceType });
        } catch (error) {
          if (!(error instanceof IntakeError)) throw error;
          issueBlock ??= error.message;
        }
      }
    }
    canDeliver = eligible && row.status === "AWAITING_COMPLIANCE" && demoIssuance?.issuedById === actor.user.id &&
      demoIssuance.authorityId === authority?.id && !demoIssuance.delivery;
  }
  if (!await db.sanctionDecision.findFirst({ where: scope, select: { id: true } })) throw missing();
  return {
    data: { ...data, current: decision.current, history: history.slice(0, limit), issued },
    meta: { nextBefore: history.length > limit ? history[limit - 1].revision : null, preview, issueBlock, canDeliver, caseVersion },
  };
}
