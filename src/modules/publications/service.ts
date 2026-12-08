import { createHash } from "node:crypto";
import type { PublicationCommand, PublicationStatus } from "../../../.local/prisma-client/enums";
import type { PublicationPreview, PublicationView } from "../../shared/publication";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { lockCaseAuthorization, lockScopedCase, requireLiveCaseSession } from "../cases/authorization-lock";
import { business, invalidState, requireCase, staleCase } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { missing, orgScope, refused, type IntakeActor } from "../intake/repository";
import { lockCaseSource } from "../verification/case-source";
import { eligiblePublicationAssignee as eligibleAssignee } from "./authorization";
import { publicationGateMessage } from "./contract";
import { eligiblePublicationSource, publicationSourceBlock } from "./source";

type CommandInput = { expectedVersion: number } & (
  { command: "CREATE_PUBLICATION" | "EDIT_PUBLICATION"; includeVehicleType: boolean } |
  { command: "SUBMIT_PUBLICATION" }
);
const readers: ("PROCESSOR" | "APPROVER")[] = ["PROCESSOR", "APPROVER"];
const revisionFields = { revision: true, schemaVersion: true, sourceRevision: true, vehicleType: true, recordedAt: true } as const;
const publicationFields = { id: true, status: true, rowVersion: true, submittedAt: true } as const;
const blockedDraft = "Hồ sơ này đã có bản công khai nội bộ. Chỉ được sửa bản đang nháp.";
const resolvingRequired = "Chỉ được chuẩn bị bản công khai khi hồ sơ đang giải quyết.";
const keyReused = () => new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
const stalePublication = () => new IntakeError("CONFLICT_VERSION", "Bản công khai đã thay đổi. Vui lòng tải lại.");
const draftRequired = () => new IntakeError("INVALID_TRANSITION", blockedDraft);

async function requirePublicationCase(db: AuthDb, actor: IntakeActor, id: string) {
  const publication = await db.publication.findFirst({
    where: { id, case: { orgUnit: orgScope(actor) } }, select: { caseId: true },
  });
  if (!publication) {
    await requireLiveCaseSession(db, actor);
    throw missing();
  }
  return publication.caseId;
}

function preview(revision: Omit<PublicationPreview, "recordedAt"> & { recordedAt: Date }): PublicationPreview {
  return { ...revision, recordedAt: revision.recordedAt.toISOString() };
}

export async function listPublication(db: AuthDb, actor: IntakeActor, caseId: string, page: number): Promise<PublicationView> {
  const row = await requireCase(db, actor, caseId, readers);
  const canProcess = await eligibleAssignee(db, actor, row, "PROCESSOR", true);
  if (!canProcess && !await eligibleAssignee(db, actor, row, "APPROVER", true)) throw refused();

  const pageSize = 20;
  const scopedCase = { orgUnit: orgScope(actor, readers) };
  const publication = await db.publication.findFirst({ where: { caseId, case: scopedCase }, select: publicationFields });
  let data: PublicationView["data"] = null;
  let hasMore = false;
  if (publication) {
    const currentRevision = publication.rowVersion - (publication.status === "PENDING_APPROVAL" ? 1 : 0);
    const scope = { publicationId: publication.id, publication: { case: scopedCase } };
    const history = await db.publicationRevision.findMany({
      where: { ...scope, revision: { lte: currentRevision } }, select: revisionFields,
      orderBy: { revision: "desc" }, skip: (page - 1) * pageSize, take: pageSize + 1,
    });
    const latest = page === 1 ? history[0] : await db.publicationRevision.findFirst({
      where: { ...scope, revision: currentRevision }, select: revisionFields,
    });
    if (!latest) throw stalePublication();
    data = { ...publication, submittedAt: publication.submittedAt?.toISOString() ?? null,
      latest: preview(latest), history: history.slice(0, pageSize).map(preview) };
    hasMore = history.length > pageSize;
  }
  const block = row.status !== "UNDER_RESOLUTION" ? resolvingRequired :
    !canProcess ? "Cần người được giao xử lý hồ sơ để tạo, sửa hoặc trình bản nháp." :
      publication?.status === "PENDING_APPROVAL" ? "Bản đã trình được khóa để rà soát nội bộ." :
        !await eligiblePublicationSource(db, row) ? publicationSourceBlock : null;
  if ((await requireCase(db, actor, caseId, readers)).version !== row.version) throw staleCase();

  return {
    data,
    page: { number: page, hasMore },
    meta: { caseVersion: row.version, writeBlock: block, closed: Boolean(row.closedAt), gateMessage: publicationGateMessage },
  };
}

const result = (id: string, status: PublicationStatus, rowVersion: number, revision: number, replayed = false) =>
  ({ id, status, rowVersion, revision, replayed });
const auditFacts = (status: PublicationStatus, revision: number, sourceRevision: number, includeVehicleType: boolean) =>
  ({ status, revision, sourceRevision, includeVehicleType });
const reasons: Record<PublicationCommand, string> = {
  CREATE_PUBLICATION: "Tạo bản nháp để rà soát nội bộ.",
  EDIT_PUBLICATION: "Lưu phiên bản nội dung nháp mới.",
  SUBMIT_PUBLICATION: "Trình và khóa phiên bản nội dung để rà soát nội bộ.",
};

export function createPublicationService(atomic: RunAuthTransaction) {
  function write(actor: IntakeActor, targetId: string, input: CommandInput, key: string, requestId: string) {
    const identity = { actorId: actor.user.id, command: input.command, key };
    const requestHash = createHash("sha256").update(JSON.stringify({ targetId, ...input })).digest("hex");
    return atomic(async (tx) => {
      const creating = input.command === "CREATE_PUBLICATION";
      const caseId = creating ? targetId : await requirePublicationCase(tx, actor, targetId);
      const scoped = await lockScopedCase(tx, actor, caseId, "PROCESSOR");
      await lockCaseAuthorization(tx, actor, scoped.orgUnitId);
      await requireLiveCaseSession(tx, actor);
      const row = await requireCase(tx, actor, caseId, ["PROCESSOR"]);
      if (row.status !== "UNDER_RESOLUTION") throw invalidState();
      if (!await eligibleAssignee(tx, actor, row, "PROCESSOR")) throw refused();

      const receipt = await tx.publicationCommandReceipt.findUnique({
        where: { actorId_command_key: identity },
        select: { requestHash: true, publicationId: true, status: true, rowVersion: true, revision: true },
      });
      if (receipt) {
        if (receipt.requestHash !== requestHash) throw keyReused();
        return result(receipt.publicationId, receipt.status, receipt.rowVersion, receipt.revision, true);
      }

      const current = await tx.publication.findUnique({
        where: { caseId }, select: { ...publicationFields, revisions: {
          select: revisionFields, orderBy: { revision: "desc" }, take: 1,
        } },
      });
      const previous = current?.revisions[0];
      if (creating) {
        if (row.version !== input.expectedVersion) throw staleCase();
        if (current) throw draftRequired();
      } else {
        if (!current || current.id !== targetId || !previous) throw missing();
        if (current.rowVersion !== input.expectedVersion) throw stalePublication();
        if (current.status !== "DRAFT") throw draftRequired();
      }

      await lockCaseSource(tx, row.eventId);
      if (!await eligiblePublicationSource(tx, row)) throw business(publicationSourceBlock);
      const publication = current ?? await tx.publication.create({ data: { caseId }, select: publicationFields });
      const submitting = input.command === "SUBMIT_PUBLICATION";
      const includeVehicleType = submitting ? previous?.vehicleType != null : input.includeVehicleType;
      const vehicleType = includeVehicleType ? row.vehicleTypeObserved : null;
      const revision = previous ? previous.revision + (submitting ? 0 : 1) : 1;
      if (submitting) {
        if (!previous || previous.sourceRevision !== row.verificationRevision || previous.vehicleType !== vehicleType) throw stalePublication();
      } else {
        await tx.publicationRevision.create({ data: {
          publicationId: publication.id, revision, sourceRevision: row.verificationRevision, vehicleType, recordedById: actor.user.id,
        } });
      }

      const status = submitting ? "PENDING_APPROVAL" : "DRAFT";
      const rowVersion = creating ? 1 : publication.rowVersion + 1;
      if (!creating) {
        const updated = await tx.publication.updateMany({
          where: { id: publication.id, rowVersion: input.expectedVersion, status: "DRAFT" },
          data: { rowVersion, status, ...(submitting && { submittedAt: new Date(), submittedById: actor.user.id }) },
        });
        if (updated.count !== 1) throw stalePublication();
      }

      await tx.auditLog.create({ data: {
        actorUserId: actor.user.id, orgUnitId: row.orgUnitId, effectiveRoleCode: "PROCESSOR",
        entityType: "Publication", entityId: publication.id, action: input.command, reason: reasons[input.command],
        requestId, oldVersion: current?.rowVersion, newVersion: rowVersion,
        ...(previous && { beforeJson: auditFacts("DRAFT", previous.revision, previous.sourceRevision, previous.vehicleType !== null) }),
        afterJson: { caseId, ...auditFacts(status, revision, row.verificationRevision, includeVehicleType) },
      } });
      const stored = await tx.publicationCommandReceipt.createMany({
        data: { ...identity, requestHash, publicationId: publication.id, status, rowVersion, revision }, skipDuplicates: true,
      });
      if (stored.count !== 1) throw keyReused();
      await requireLiveCaseSession(tx, actor);
      if (!await eligibleAssignee(tx, actor, row, "PROCESSOR")) throw refused();
      return result(publication.id, status, rowVersion, revision);
    });
  }

  async function refuseApproval(db: AuthDb, actor: IntakeActor, id: string): Promise<never> {
    const caseId = await requirePublicationCase(db, actor, id);
    const row = await requireCase(db, actor, caseId, ["APPROVER"]);
    if (row.status !== "UNDER_RESOLUTION") throw invalidState();
    if (!await eligibleAssignee(db, actor, row, "APPROVER")) throw refused();
    throw new IntakeError("PUBLICATION_POLICY_UNVERIFIED", publicationGateMessage);
  }

  return { write, refuseApproval };
}
