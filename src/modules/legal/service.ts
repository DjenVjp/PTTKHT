import { createHash } from "node:crypto";
import { isLiveSession, type AuthDb, type RunAuthTransaction } from "../auth/repository";
import { IntakeError } from "../intake/errors";
import { missing, refused, type IntakeActor } from "../intake/repository";
import { lockCatalogAccess, requireCatalogAccess } from "./access";
import type { RuleCommand } from "./contract";
import { contributedToRule } from "./queries";

const receiptFields = { ruleId: true, version: true, revision: true } as const;
const writeFields = {
  id: true, createdById: true, reviewStatus: true, version: true, currentRevision: true,
  archivedAt: true, replacementId: true,
  current: { select: { review: { select: { outcome: true } } } },
} as const;
const conflict = () => new IntakeError("CONFLICT_VERSION", "Danh mục đã thay đổi. Hãy tải bản hiện tại để đối chiếu.");
const invalidState = (message: string) => new IntakeError("INVALID_TRANSITION", message);
const badReplacement = () => new IntakeError("BUSINESS_RULE_VIOLATION", "Chọn một bản thay thế khác còn mở trong cùng đơn vị.");

async function findWriteRows(tx: AuthDb, unitId: string, id: string, replacementId: string | null) {
  // Both rows are locked in the same order, including for reciprocal links.
  const rows = await tx.$queryRaw<{ id: string; archived_at: Date | null }[]>`
    SELECT id, archived_at FROM penalty_rules
    WHERE org_unit_id = ${unitId}::uuid AND (id = ${id}::uuid OR id = ${replacementId}::uuid)
    ORDER BY id FOR UPDATE
  `;
  const row = rows.find((candidate) => candidate.id === id);
  const replacement = rows.find((candidate) => candidate.id === replacementId);
  return { row, replacement };
}

export function createLegalService(atomic: RunAuthTransaction) {
  async function write(actor: IntakeActor, id: string | null, input: RuleCommand, key: string, requestId: string) {
    const { kind, fields } = input;
    const actorId = actor.user.id;
    const duty = kind === "REVIEW" ? "review" : "admin";
    const requestHash = createHash("sha256").update(JSON.stringify({ id, kind, fields })).digest("hex");
    const identity = { actorId, command: kind, key };
    return atomic(async (tx) => {
      const { unitId } = await requireCatalogAccess(tx, actor, duty);
      // Serialize the same key even for creation, when there is no subject row.
      const lockKey = `penalty-rule:${actorId}:${kind}:${key}`;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}::text, 0))::text`;
      const replacementId = input.kind === "ARCHIVE" ? input.fields.replacementId : null;
      const locked = id ? await findWriteRows(tx, unitId, id, replacementId) : undefined;
      const { reviewAuthorizationId } = await lockCatalogAccess(tx, actor, duty);

      if (locked && (!locked.row || (replacementId && !locked.replacement))) throw missing();
      const previous = id ? await tx.penaltyRule.findFirst({ where: { id, orgUnitId: unitId }, select: writeFields }) : null;
      if (id && !previous) throw missing();
      if (kind === "REVIEW" && previous && await contributedToRule(tx, previous, actorId)) throw refused();
      const receipt = await tx.penaltyRuleReceipt.findUnique({
        where: { actorId_command_key: identity }, select: {
          ...receiptFields, requestHash: true, reviewAuthorizationId: true, rule: { select: { orgUnitId: true } },
        },
      });
      if (receipt) {
        if (receipt.rule.orgUnitId !== unitId) throw missing();
        if (kind === "REVIEW" && receipt.reviewAuthorizationId !== reviewAuthorizationId) throw refused();
        if (receipt.requestHash !== requestHash) {
          throw new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã yêu cầu đã dùng cho thao tác có dữ liệu khác.");
        }
        if (!await isLiveSession(tx, actor.id, actorId, new Date())) {
          throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        }
        return { ruleId: receipt.ruleId, version: receipt.version, revision: receipt.revision, replayed: true };
      }

      let ruleId: string;
      let version: number;
      let revision: number;
      let review = previous?.current.review?.outcome ?? null;
      let archived = false;
      if (input.kind === "CREATE") {
        const created = await tx.penaltyRule.create({
          data: { orgUnitId: unitId, createdById: actorId },
          select: { id: true, version: true, currentRevision: true },
        });
        ({ id: ruleId, version, currentRevision: revision } = created);
        await tx.penaltyRuleRevision.create({ data: {
          ...input.fields, ruleId, revision, savedById: actorId,
        } });
      } else {
        if (!previous) throw missing();
        if (input.fields.expectedVersion !== previous.version) throw conflict();
        if (previous.archivedAt) throw invalidState("Bản ghi đã lưu trữ.");
        ruleId = previous.id;
        version = previous.version + 1;
        revision = previous.currentRevision;
        if (input.kind === "EDIT") {
          revision += 1;
          const { title, documentCode, citation, sourceUrl, notes, reason } = input.fields;
          await tx.penaltyRule.update({ where: { id: ruleId }, data: { version, currentRevision: revision } });
          await tx.penaltyRuleRevision.create({
            data: { ruleId, revision, title, documentCode, citation, sourceUrl, notes, reason, savedById: actorId },
          });
          review = null;
        } else if (input.kind === "REVIEW") {
          if (input.fields.expectedRevision !== revision) throw conflict();
          if (review) throw invalidState("Phiên bản này đã có kết quả rà soát.");
          review = input.fields.outcome;
          await tx.penaltyRule.update({ where: { id: ruleId }, data: { version } });
          await tx.penaltyRuleReview.create({ data: {
            ruleId, revision, reviewedById: actorId, outcome: review, reason: fields.reason,
          } });
        } else {
          if (replacementId === ruleId || locked?.replacement?.archived_at) throw badReplacement();
          archived = true;
          await tx.penaltyRule.update({ where: { id: ruleId }, data: {
            version, archivedAt: new Date(), archivedById: actorId, archiveReason: fields.reason, replacementId,
          } });
        }
      }

      const result = { ruleId, version, revision };
      await tx.auditLog.create({ data: {
        actorUserId: actorId, effectiveRoleCode: kind === "REVIEW" ? "APPROVER" : "ADMIN", orgUnitId: unitId,
        action: `LEGAL_RULE_${kind}`, entityType: "PenaltyRule", entityId: ruleId, requestId, reason: fields.reason,
        oldVersion: previous?.version, newVersion: version,
        ...(previous ? { beforeJson: {
          revision: previous.currentRevision, reviewStatus: previous.reviewStatus,
          review: previous.current.review?.outcome ?? null, archived: false,
        } } : {}),
        afterJson: { revision, reviewStatus: "PENDING_REVIEW", review, archived, replacementId,
          ...(kind === "REVIEW" && reviewAuthorizationId ? { reviewAuthorizationId } : {}) },
      } });
      await tx.penaltyRuleReceipt.create({ data: {
        ...identity, ...result, requestHash, reviewAuthorizationId: kind === "REVIEW" ? reviewAuthorizationId : null,
      } });
      if (!await isLiveSession(tx, actor.id, actorId, new Date())) {
        throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
      }
      return { ...result, replayed: false };
    });
  }

  return { write };
}
