import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { missing, type IntakeActor } from "../intake/repository";
import { lockCatalogAccess, requireCatalogAccess } from "./access";
import { demoBasis, demoCaseIds } from "./demo-basis";

const actorName = { select: { displayNameMock: true } } as const;
const reviewSummary = { outcome: true } as const;
const ruleSummary = {
  id: true, reviewStatus: true, version: true, currentRevision: true, archivedAt: true,
  current: { select: { title: true, documentCode: true, review: { select: reviewSummary } } },
} as const;
const revisionDetails = {
  revision: true, title: true, documentCode: true, citation: true, sourceUrl: true, notes: true,
  reason: true, savedAt: true, savedBy: actorName,
  review: { select: { outcome: true, reason: true, reviewedAt: true, reviewedBy: actorName } },
} as const;

export async function contributedToRule(db: AuthDb, rule: { id: string; createdById: string }, actorId: string) {
  return rule.createdById === actorId || Boolean(await db.penaltyRuleRevision.findFirst({
    where: { ruleId: rule.id, savedById: actorId }, select: { revision: true },
  }));
}

export function listLegalRules(atomic: RunAuthTransaction, actor: IntakeActor,
  { cursor, limit, openOnly }: { cursor?: string; limit: number; openOnly?: string },
) {
  return atomic(async (tx) => {
    const access = await lockCatalogAccess(tx, actor, "read");
    const where = { orgUnitId: access.unitId, ...(openOnly ? { archivedAt: null } : {}) };
    const anchor = cursor && await tx.penaltyRule.findFirst({
      where: { ...where, id: cursor }, select: { id: true, createdAt: true },
    });
    if (cursor && !anchor) throw missing();
    const rows = await tx.penaltyRule.findMany({
      where: anchor ? { ...where, OR: [
        { createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } },
      ] } : where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: ruleSummary,
    });
    return {
      data: rows.slice(0, limit),
      page: { nextCursor: rows.length > limit ? rows[limit - 1].id : null },
      canCreate: access.admin,
    };
  });
}

export function readLegalRule(atomic: RunAuthTransaction, actor: IntakeActor, id: string, before?: number) {
  return atomic(async (tx) => {
    const { unitId } = await requireCatalogAccess(tx, actor, "read");
    await tx.$queryRaw`SELECT id FROM penalty_rules WHERE id = ${id}::uuid AND org_unit_id = ${unitId}::uuid FOR SHARE`;
    const access = await lockCatalogAccess(tx, actor, "read");
    const row = await tx.penaltyRule.findFirst({
      where: { id, orgUnitId: access.unitId },
      select: {
        ...ruleSummary, createdById: true, archiveReason: true, archivedBy: actorName,
        replacement: { select: { id: true, current: { select: { title: true } } } },
        current: { select: revisionDetails },
      },
    });
    if (!row) throw missing();
    if (before !== undefined && !await tx.penaltyRuleRevision.findUnique({
      where: { ruleId_revision: { ruleId: id, revision: before } }, select: { revision: true },
    })) throw missing();

    const { createdById, ...data } = row;
    const reviewed = row.current.review !== null;
    const self = (access.review || access.verifyDemo) && await contributedToRule(tx, { id, createdById }, actor.user.id);
    const reviewBlock = row.archivedAt ? "Bản ghi đã lưu trữ." :
      self ? "Người từng nhập nội dung không được rà soát bản ghi này." :
        reviewed ? "Phiên bản này đã có kết quả rà soát." : null;
    const history = await tx.penaltyRuleRevision.findMany({
      where: { ruleId: id, revision: { lt: before ?? row.currentRevision } },
      orderBy: { revision: "desc" }, take: 11, select: revisionDetails,
    });
    const current = row.current;
    const demoEligible = access.verifyDemo && !self && !row.archivedAt && current.review?.outcome !== "NEEDS_CHANGES" &&
      current.documentCode === demoBasis.documentCode && current.citation === demoBasis.citation && current.sourceUrl === demoBasis.sourceUrl;
    const verification = access.verifyDemo ? await tx.demoRuleVerification.findUnique({
      where: { ruleId_revision: { ruleId: id, revision: row.currentRevision } },
      select: { case: { select: { caseNumber: true } } },
    }) : null;
    const demoCases = demoEligible && !verification ? await tx.violationCase.findMany({
      where: { id: { in: demoCaseIds() }, orgUnitId: unitId, status: "UNDER_RESOLUTION", sourceType: "SIMULATED",
        occurredAt: new Date(demoBasis.occurredAt), vehicleTypeObserved: demoBasis.vehicleType,
        event: { orgUnitId: unitId, sourceType: "SIMULATED" }, violationType: { code: demoBasis.violationCode } },
      orderBy: { caseNumber: "asc" }, select: { id: true, caseNumber: true, plateObserved: true },
    }) : [];
    return {
      data: {
        ...data,
        canEdit: access.admin && !row.archivedAt, canArchive: access.admin && !row.archivedAt,
        canReview: access.review && !reviewBlock, reviewBlock: access.review ? reviewBlock : null,
        demoCases, demoVerifiedCase: verification?.case.caseNumber ?? null,
      },
      history: history.slice(0, 10),
      nextBefore: history.length > 10 ? history[9].revision : null,
    };
  });
}
