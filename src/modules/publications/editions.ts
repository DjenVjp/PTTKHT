import type { z } from "zod";
import type { PublicationEdition, PublicationEditionStatus, PublicationEditionRevision } from "../../../.local/prisma-client/client";
import { getProjectProfile } from "../../shared/project-profile";
import { finalDemoConnection } from "../../shared/db/qa-target";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { lockCaseAuthorization, lockScopedCase, requireLiveCaseSession } from "../cases/authorization-lock";
import { caseIdInput } from "../cases/contract";
import { business, invalidState, recoverable, requireCase, staleCase, type StoredCase } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { missing, orgScope, refused, type IntakeActor } from "../intake/repository";
import { lockCaseSource } from "../verification/case-source";
import { eligiblePublicationAssignee, requirePublicationReviewAuthority } from "./authorization";
import { editionCommand, editionPolicyVersion, editionPurpose, editionSchemaVersion, editionSnapshot,
  publicationReviewActions, type PublicationReview } from "./edition-contract";
import { digestJson, loadEditionSource, previewDigest } from "./edition-source";

export const staleEdition = () => new IntakeError("CONFLICT_VERSION", "Phiên bản Publication đã thay đổi. Vui lòng tải lại.");
const keyReused = () => new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
export const editionPolicyBlocked = () => new IntakeError("PUBLICATION_POLICY_UNVERIFIED", "Chính sách phát hành nội bộ của vòng mô phỏng chưa khả dụng.");
const openCandidate = { in: ["DRAFT", "PENDING_APPROVAL"] as PublicationEditionStatus[] };
const approvalCommand = "APPROVE_PUBLICATION_EDITION";

export async function requireEditionProfile(db: AuthDb) {
  const profile = getProjectProfile();
  if (profile === "8d2-demo" || (profile === "final-demo" && await finalDemoConnection(db))) return;
  throw editionPolicyBlocked();
}

async function requireProcessor(db: AuthDb, actor: IntakeActor, row: StoredCase) {
  await requireLiveCaseSession(db, actor);
  const assignment = row.assignments.find(({ duty, assignedToId }) => duty === "PROCESSOR" && assignedToId === actor.user.id);
  if (!assignment || !await eligiblePublicationAssignee(db, actor, row, "PROCESSOR")) throw refused();
  return assignment;
}

function validateRevision(revision: PublicationEditionRevision, source: Awaited<ReturnType<typeof loadEditionSource>>) {
  const stored = editionSnapshot.safeParse(revision.payload);
  const digest = previewDigest(revision.editionId, revision.contentVersion, source.payload);
  if (!stored.success || revision.schemaVersion !== editionSchemaVersion || revision.policyVersion !== editionPolicyVersion ||
      revision.sourceFingerprint !== source.sourceFingerprint || revision.previewDigest !== digest ||
      previewDigest(revision.editionId, revision.contentVersion, stored.data) !== digest) throw staleEdition();
}

export function activeDemoRound(round: { startedAt: Date; endsAt: Date } | null, now: Date) {
  return round && round.startedAt <= now && now < round.endsAt &&
    round.endsAt.getTime() - round.startedAt.getTime() <= 30 * 86_400_000 ? round : null;
}

async function requireActiveRound(db: AuthDb, row: StoredCase, clock: () => Date, roundId?: string | null) {
  const binding = await db.publicationFixtureBinding.findUnique({
    where: { eventId: row.eventId }, select: { demoRound: true },
  });
  const round = binding?.demoRound;
  if (!round) {
    if (binding) throw editionPolicyBlocked();
    throw business("Cần fixture mô phỏng đã đăng ký cho hồ sơ.");
  }
  if ((roundId !== undefined && roundId !== round.id) || !activeDemoRound(round, clock())) throw editionPolicyBlocked();
  return round;
}

type SlotVersion = { id: string; rowVersion: number } | null;

function verifySlot(slot: SlotVersion, expected: SlotVersion) {
  if (slot?.id !== expected?.id || slot?.rowVersion !== expected?.rowVersion) throw staleEdition();
}

function currentSlot(db: AuthDb, caseId: string) {
  return db.publicationEdition.findFirst({ where: { caseId, status: "PUBLISHED" } });
}

async function lockCaseEditions(db: AuthDb, caseId: string) {
  await db.$queryRaw`
    SELECT id FROM publication_editions
    WHERE case_id = ${caseId}::uuid AND status IN ('DRAFT', 'PENDING_APPROVAL', 'PUBLISHED')
    ORDER BY id FOR UPDATE
  `;
}

const slotTarget = (edition: PublicationEdition): SlotVersion =>
  edition.baseEditionId && edition.baseRowVersion !== null
    ? { id: edition.baseEditionId, rowVersion: edition.baseRowVersion } : null;

async function advanceEdition(db: AuthDb, edition: PublicationEdition,
  data: Parameters<AuthDb["publicationEdition"]["updateMany"]>[0]["data"]) {
  const { count } = await db.publicationEdition.updateMany({
    where: { id: edition.id, rowVersion: edition.rowVersion, status: edition.status },
    data: { ...data, rowVersion: edition.rowVersion + 1 },
  });
  if (count !== 1) throw staleEdition();
}

async function auditEdition(db: AuthDb, row: StoredCase, actor: IntakeActor, requestId: string,
  event: { id: string; oldVersion?: number; rowVersion: number; status: PublicationEditionStatus; contentVersion: number;
    action: string; occurredAt: Date; authorityProfileId?: string; reasonCode?: string; closeCommand?: string }) {
  const { id, oldVersion, rowVersion, status, contentVersion, action, occurredAt, authorityProfileId, reasonCode, closeCommand } = event;
  await db.auditLog.create({ data: {
    actorUserId: actor.user.id, orgUnitId: row.orgUnitId,
    effectiveRoleCode: authorityProfileId ? "APPROVER" : "PROCESSOR",
    entityType: "PublicationEdition", entityId: id, action, occurredAt, requestId, oldVersion, newVersion: rowVersion,
    afterJson: { caseId: row.id, status, contentVersion, policyVersion: editionPolicyVersion,
      ...(authorityProfileId && { authorityProfileId }), ...(reasonCode && { reasonCode }), ...(closeCommand && { closeCommand }) },
  } });
}

async function withdrawSlot(db: AuthDb, row: StoredCase, actor: IntakeActor, edition: PublicationEdition,
  event: { action: string; reasonCode: "REPLACED" | "MANUAL_WITHDRAWAL" | "VEHICLE_MISIDENTIFIED";
    commandReason?: string; closeCommand?: string; occurredAt: Date; requestId: string; authorityProfileId: string }) {
  await advanceEdition(db, edition, { status: "WITHDRAWN", endedAt: event.occurredAt, endedById: actor.user.id,
    endCode: event.reasonCode, endReason: event.commandReason });
  const replaced = { id: edition.id, rowVersion: edition.rowVersion + 1 };
  await auditEdition(db, row, actor, event.requestId, {
    ...event, reasonCode: event.commandReason ?? event.reasonCode, ...replaced, oldVersion: edition.rowVersion,
    status: "WITHDRAWN", contentVersion: edition.currentContentVersion,
  });
  return replaced;
}

// Called by Gate 8C after its closure guards, with the Case already locked.
export async function withdrawPublicationOnClose(db: AuthDb, row: StoredCase, actor: IntakeActor,
  occurredAt: Date, requestId: string, authorityProfileId: string) {
  const profile = getProjectProfile();
  if (profile !== "8d2-demo" && profile !== "final-demo") return;
  await requireEditionProfile(db);
  await lockCaseEditions(db, row.id);
  const slot = await currentSlot(db, row.id);
  if (slot) await withdrawSlot(db, row, actor, slot, {
    action: "WITHDRAW_PUBLICATION_ON_CLOSE", reasonCode: "VEHICLE_MISIDENTIFIED",
    closeCommand: "CLOSE_NO_PENALTY", occurredAt, requestId, authorityProfileId,
  });
}

function reviewAction(command: string, edition: PublicationEdition): PublicationReview {
  if (command === "WITHDRAW_PUBLICATION_EDITION") return { action: publicationReviewActions.withdraw };
  if (command === "DISCARD_PUBLICATION_EDITION") return { action: publicationReviewActions.discard };
  if (!edition.submittedById || !edition.submittedAssignmentId) throw invalidState();
  return { action: edition.baseEditionId ? publicationReviewActions.replace : publicationReviewActions.approve,
    submission: { submittedById: edition.submittedById, submittedAssignmentId: edition.submittedAssignmentId } };
}

export function createPublicationEditionService(atomic: RunAuthTransaction, clock = () => new Date()) {
  async function write(actor: IntakeActor, target: string, command: z.input<typeof editionCommand>, requestKey: string, requestId: string) {
    const profile = getProjectProfile();
    if (profile !== "8d2-demo" && profile !== "final-demo") throw editionPolicyBlocked();
    const targetId = caseIdInput.parse(target);
    const input = editionCommand.parse(command);
    const creating = input.command === "CREATE_PUBLICATION_EDITION";
    const submitting = input.command === "SUBMIT_PUBLICATION_EDITION";
    const approving = input.command === approvalCommand;
    const reviewing = approving || input.command === "WITHDRAW_PUBLICATION_EDITION" || input.command === "DISCARD_PUBLICATION_EDITION";
    const duty = reviewing ? "APPROVER" : "PROCESSOR";
    const identity = { actorId: actor.user.id, command: input.command, key: caseIdInput.parse(requestKey) };
    const requestHash = digestJson({ targetId, ...input });

    return atomic(async (tx) => {
      await requireEditionProfile(tx);
      await requireLiveCaseSession(tx, actor);
      const targetEdition = creating ? null : await tx.publicationEdition.findFirst({
        where: { id: targetId, case: { orgUnit: orgScope(actor) } }, select: { caseId: true },
      });
      if (!creating && !targetEdition) throw missing();
      const caseId = targetEdition?.caseId ?? targetId;
      const scoped = await lockScopedCase(tx, actor, caseId, duty);
      const submitter = approving ? await tx.publicationEdition.findUnique({
        where: { id: targetId }, select: { submittedById: true },
      }) : null;
      await lockCaseAuthorization(tx, actor, scoped.orgUnitId, { approver: reviewing,
        submittedById: submitter?.submittedById ?? undefined });
      const row = await requireCase(tx, actor, caseId, [duty]);
      await requireLiveCaseSession(tx, actor);
      if (!await eligiblePublicationAssignee(tx, actor, row, duty, true)) throw refused();
      if (!recoverable(row.status)) throw invalidState();
      if (creating && input.purpose !== editionPurpose) throw editionPolicyBlocked();
      if (!reviewing || approving) await lockCaseSource(tx, row.eventId);
      await lockCaseEditions(tx, caseId);
      const current = creating ? null : await tx.publicationEdition.findUnique({
        where: { id: targetId }, include: { currentRevision: true },
      });
      if (!creating && !current) throw missing();
      const review = reviewing && current ? reviewAction(input.command, current) : null;
      const authorityProfileId = review ? await requirePublicationReviewAuthority(tx, actor, caseId, review) : undefined;

      const receipt = await tx.publicationEditionCommandReceipt.findUnique({ where: { actorId_command_key: identity } });
      if (receipt) {
        if (receipt.requestHash !== requestHash) throw keyReused();
        if (submitting && current?.submittedAssignmentId !== (await requireProcessor(tx, actor, row)).id) throw staleEdition();
        return { id: receipt.editionId, rowVersion: receipt.rowVersion, contentVersion: receipt.contentVersion,
          status: receipt.status, replayed: true, ...(receipt.replacedEditionId && receipt.replacedRowVersion && {
            replaced: { id: receipt.replacedEditionId, rowVersion: receipt.replacedRowVersion },
          }) };
      }

      if (creating && row.version !== input.expectedCaseVersion) throw staleCase();
      if (!creating && current!.rowVersion !== input.expectedVersion) throw staleEdition();
      const now = clock();
      let id: string;
      let rowVersion: number;
      let contentVersion: number;
      let status: PublicationEditionStatus;
      let replaced: { id: string; rowVersion: number } | undefined;
      let reasonCode: string | undefined;
      let auditAction: string = input.command;
      let activeRoundId: string | undefined;

      if (review && current && authorityProfileId) {
        id = current.id;
        rowVersion = current.rowVersion + 1;
        contentVersion = current.currentContentVersion;
        if (input.command === approvalCommand) {
          if (current.status !== "PENDING_APPROVAL") throw invalidState();
          if (current.submittedContentVersion !== input.contentVersion || current.currentRevision.previewDigest !== input.previewDigest) throw staleEdition();
          verifySlot(slotTarget(current), input.expectedCurrent);
          const slot = await currentSlot(tx, caseId);
          verifySlot(slot, input.expectedCurrent);
          const publishTime = clock();
          const round = await requireActiveRound(tx, row, clock, current.demoRoundId);
          activeRoundId = round.id;
          validateRevision(current.currentRevision, await loadEditionSource(tx, row, publishTime));
          if (slot) {
            auditAction = "REPLACE_PUBLICATION_EDITION";
            reasonCode = current.correctionReason ?? undefined;
            replaced = await withdrawSlot(tx, row, actor, slot, {
              action: auditAction, reasonCode: "REPLACED", requestId, authorityProfileId, occurredAt: publishTime,
            });
          }
          status = "PUBLISHED";
          await tx.publicationEditionApproval.create({ data: {
            editionId: id, contentVersion, previewDigest: input.previewDigest, policyVersion: editionPolicyVersion,
            approvedById: actor.user.id, orgUnitId: row.orgUnitId, authorityProfileId, approvedAt: publishTime,
          } });
          await advanceEdition(tx, current, { status, publishedAt: publishTime, expiresAt: round.endsAt });
          await auditEdition(tx, row, actor, requestId, {
            id, status, rowVersion, oldVersion: current.rowVersion, contentVersion, action: auditAction,
            occurredAt: publishTime, authorityProfileId, reasonCode,
          });
        } else if (input.command === "WITHDRAW_PUBLICATION_EDITION") {
          if (current.status !== "PUBLISHED") throw invalidState();
          status = "WITHDRAWN";
          await withdrawSlot(tx, row, actor, current, {
            action: auditAction, reasonCode: "MANUAL_WITHDRAWAL", commandReason: input.reason, occurredAt: now,
            requestId, authorityProfileId,
          });
        } else if (input.command === "DISCARD_PUBLICATION_EDITION") {
          if (current.status !== "DRAFT" && current.status !== "PENDING_APPROVAL") throw invalidState();
          status = "DISCARDED";
          await advanceEdition(tx, current, { status, endedAt: now, endedById: actor.user.id, endReason: input.reason });
          await auditEdition(tx, row, actor, requestId, { id, status, rowVersion, oldVersion: current.rowVersion,
            contentVersion, action: auditAction, occurredAt: now, authorityProfileId, reasonCode: input.reason });
        } else throw invalidState();
      } else {
        const assignment = await requireProcessor(tx, actor, row);
        const round = await requireActiveRound(tx, row, clock, creating ? undefined : current?.demoRoundId);
        activeRoundId = round.id;
        const source = await loadEditionSource(tx, row, clock());
        let edition: PublicationEdition;
        if (creating) {
          if (Boolean(input.expectedCurrent) !== Boolean(input.reason)) throw business("Đính chính cần đúng bản đang phát hành và mã lý do.");
          verifySlot(await currentSlot(tx, caseId), input.expectedCurrent);
          if (await tx.publicationEdition.findFirst({ where: { caseId, OR: [
            { status: openCandidate }, { status: "WITHDRAWN", endCode: "MANUAL_WITHDRAWAL" },
          ] }, select: { id: true } })) throw invalidState();
          const { _max } = await tx.publicationEdition.aggregate({ where: { caseId }, _max: { editionNo: true } });
          edition = await tx.publicationEdition.create({ data: { caseId, purpose: editionPurpose, editionNo: (_max.editionNo ?? 0) + 1,
            demoRoundId: round.id, baseEditionId: input.expectedCurrent?.id, baseRowVersion: input.expectedCurrent?.rowVersion,
            correctionReason: input.reason } });
          reasonCode = input.reason;
        } else {
          if (!current || current.status !== "DRAFT") throw invalidState();
          if (submitting && current.currentContentVersion !== input.contentVersion) throw staleEdition();
          verifySlot(await currentSlot(tx, caseId), slotTarget(current));
          edition = current;
        }
        id = edition.id;
        contentVersion = creating || submitting ? edition.currentContentVersion : edition.currentContentVersion + 1;
        if (submitting && current) validateRevision(current.currentRevision, source);
        else await tx.publicationEditionRevision.create({ data: {
          ...source, editionId: id, contentVersion, previewDigest: previewDigest(id, contentVersion, source.payload),
          schemaVersion: editionSchemaVersion, policyVersion: editionPolicyVersion, recordedById: actor.user.id, recordedAt: now,
        } });
        status = submitting ? "PENDING_APPROVAL" : "DRAFT";
        rowVersion = creating ? 1 : edition.rowVersion + 1;
        if (!creating) await advanceEdition(tx, edition, {
          status, currentContentVersion: contentVersion, ...(submitting && {
            submittedAt: now, submittedById: actor.user.id, submittedAssignmentId: assignment.id, submittedContentVersion: contentVersion,
          }),
        });
        await auditEdition(tx, row, actor, requestId, {
          id, status, rowVersion, oldVersion: current?.rowVersion, contentVersion, action: auditAction, occurredAt: now, reasonCode,
        });
      }

      const stored = await tx.publicationEditionCommandReceipt.createMany({
        data: { ...identity, requestHash, editionId: id, status, rowVersion, contentVersion,
          replacedEditionId: replaced?.id, replacedRowVersion: replaced?.rowVersion }, skipDuplicates: true,
      });
      if (stored.count !== 1) throw keyReused();
      if (review) await requirePublicationReviewAuthority(tx, actor, caseId, review);
      else await requireProcessor(tx, actor, row);
      if (activeRoundId) await requireActiveRound(tx, row, clock, activeRoundId);
      return { id, status, rowVersion, contentVersion, replayed: false, ...(replaced && { replaced }) };
    });
  }
  return { write };
}
