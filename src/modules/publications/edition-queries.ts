import type { AuthDb } from "../auth/repository";
import { requireLiveCaseSession } from "../cases/authorization-lock";
import { caseAuthority, recoverable, requireCase } from "../cases/policy";
import { missing, orgScope, refused, type IntakeActor } from "../intake/repository";
import { eligiblePublicationAssignee } from "./authorization";
import { editionSnapshot, publicationReviewActions } from "./edition-contract";
import { activeDemoRound, requireEditionProfile } from "./editions";

const pageSize = 10;
const summary = {
  id: true, editionNo: true, status: true, rowVersion: true, currentContentVersion: true,
  publishedAt: true, expiresAt: true, endedAt: true, endCode: true, endReason: true,
  demoRoundId: true, baseEditionId: true, baseRowVersion: true, submittedAt: true, submittedById: true,
} as const;

async function readableCase(db: AuthDb, actor: IntakeActor, id: string) {
  await requireEditionProfile(db);
  await requireLiveCaseSession(db, actor);
  const row = await requireCase(db, actor, id, ["PROCESSOR", "APPROVER"]);
  const processor = await eligiblePublicationAssignee(db, actor, row, "PROCESSOR", true);
  const approver = await eligiblePublicationAssignee(db, actor, row, "APPROVER", true);
  if (!processor && !approver) throw refused();
  return { row, processor, approver };
}

export async function listPublicationEditions(db: AuthDb, actor: IntakeActor, id: string, before?: number, now = new Date()) {
  const { row, processor, approver } = await readableCase(db, actor, id);
  const caseOpen = recoverable(row.status);
  const authority = approver && caseOpen ? await caseAuthority(db, actor.user.id, row.orgUnitId, now) : null;
  const [editions, currentSlot, candidate, binding, withdrawn, legacy] = await Promise.all([
    db.publicationEdition.findMany({ where: { caseId: id, editionNo: before ? { lt: before } : undefined },
      orderBy: { editionNo: "desc" }, take: pageSize + 1, select: summary }),
    db.publicationEdition.findFirst({ where: { caseId: id, status: "PUBLISHED" }, select: { ...summary, approval: { select: { editionId: true } } } }),
    db.publicationEdition.findFirst({ where: { caseId: id, status: { in: ["DRAFT", "PENDING_APPROVAL"] } }, select: summary }),
    db.publicationFixtureBinding.findUnique({ where: { eventId: row.eventId }, select: { demoRound: true } }),
    db.publicationEdition.findFirst({ where: { caseId: id, status: "WITHDRAWN", endCode: "MANUAL_WITHDRAWAL" }, select: { id: true } }),
    db.publication.findUnique({ where: { caseId: id }, select: { id: true } }),
  ]);
  const round = activeDemoRound(binding?.demoRound ?? null, now);
  const effectivePublicationId = currentSlot?.approval && currentSlot.demoRoundId === binding?.demoRound?.id &&
    round && currentSlot.publishedAt && currentSlot.expiresAt && currentSlot.publishedAt <= now && now < currentSlot.expiresAt
    ? currentSlot.id : null;
  const caseBlock = caseOpen ? null : "Trạng thái hồ sơ hiện tại chỉ cho phép xem lịch sử.";
  const roundBlock = round ? null : "Chưa có vòng mô phỏng đang hiệu lực cho hồ sơ.";
  const processorBlock = processor ? null : "Chỉ người xử lý đang được giao mới được thực hiện.";
  const reviewBlock = (action: string) => caseBlock ?? (authority?.actions.includes(action) ? null : "Thiếu quyền duyệt được giao cho thao tác này.");
  const draftBlock = caseBlock ?? processorBlock ?? roundBlock ??
    (candidate?.status === "DRAFT" ? null : "Cần một bản nháp đang mở.");
  const approvalBlock = caseBlock ?? roundBlock ??
    (candidate?.status !== "PENDING_APPROVAL" ? "Cần bản đã trình duyệt." :
      candidate.submittedById === actor.user.id ? "Người trình không được tự duyệt." :
        reviewBlock(candidate.baseEditionId ? publicationReviewActions.replace : publicationReviewActions.approve));
  return {
    data: { editions: editions.slice(0, pageSize), currentSlot, effectivePublicationId, candidate, legacy },
    meta: { caseVersion: row.version, closed: Boolean(row.closedAt),
      next: editions.length > pageSize ? editions[pageSize - 1].editionNo : null,
      blocked: {
        create: caseBlock ?? processorBlock ?? roundBlock ?? (candidate || withdrawn
          ? "Hồ sơ đã có ứng viên mở hoặc bản đã thu hồi thủ công." : null),
        edit: draftBlock, submit: draftBlock, approve: approvalBlock,
        withdraw: reviewBlock(publicationReviewActions.withdraw) ?? (currentSlot ? null : "Chưa có bản đang chiếm vị trí phát hành."),
        discard: reviewBlock(publicationReviewActions.discard) ?? (candidate ? null : "Chưa có ứng viên đang mở."),
      },
    },
  };
}

export async function readPublicationEdition(db: AuthDb, actor: IntakeActor, id: string, before?: number) {
  await requireEditionProfile(db);
  await requireLiveCaseSession(db, actor);
  const edition = await db.publicationEdition.findFirst({ where: { id, case: { orgUnit: orgScope(actor) } },
    select: { ...summary, caseId: true, currentRevision: true, submittedRevision: true,
      approval: { select: { approvedAt: true, contentVersion: true } },
      revisions: { where: before ? { contentVersion: { lt: before } } : undefined, orderBy: { contentVersion: "desc" },
        take: pageSize + 1, select: { contentVersion: true, recordedAt: true } },
    },
  });
  if (!edition) throw missing();
  await readableCase(db, actor, edition.caseId);
  const { currentRevision, submittedRevision, revisions, ...metadata } = edition;
  const revision = submittedRevision ?? currentRevision;
  return { data: { ...metadata, preview: {
    payload: editionSnapshot.parse(revision.payload), contentVersion: revision.contentVersion, schemaVersion: revision.schemaVersion,
    policyVersion: revision.policyVersion, previewDigest: revision.previewDigest, sourceRevision: revision.sourceRevision,
  }, history: revisions.slice(0, pageSize) }, meta: { next: revisions.length > pageSize ? revisions[pageSize - 1].contentVersion : null } };
}
