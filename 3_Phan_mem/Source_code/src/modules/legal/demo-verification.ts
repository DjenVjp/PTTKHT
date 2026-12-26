import { createHash } from "node:crypto";
import type { z } from "zod";
import type { RunAuthTransaction } from "../auth/repository";
import { lockWriteIdentity } from "../auth/write-identity";
import { business, invalidState } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { missing, refused, type IntakeActor } from "../intake/repository";
import { demoReviewerAccess } from "./access";
import type { verifyDemoRuleInput } from "./contract";
import { demoBasis, matchesDemoCase } from "./demo-basis";
import { contributedToRule } from "./queries";

export function verifyDemoRule(atomic: RunAuthTransaction, actor: IntakeActor, id: string,
  input: z.infer<typeof verifyDemoRuleInput>, key: string, requestId: string) {
  const actorId = actor.user.id;
  const identity = { actorId, command: "VERIFY_DEMO" as const, key };
  const requestHash = createHash("sha256").update(JSON.stringify({ id, input })).digest("hex");
  return atomic(async (tx) => {
    const { unitId } = await demoReviewerAccess(tx, actor);
    const lock = `penalty-rule:${actorId}:${identity.command}:${key}`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}::text, 0))::text`;
    await tx.$queryRaw`SELECT id FROM penalty_rules WHERE id = ${id}::uuid AND org_unit_id = ${unitId}::uuid FOR UPDATE`;
    await lockWriteIdentity(tx, actor.id, actorId, unitId);
    await tx.$queryRaw`SELECT id FROM user_permissions WHERE user_id = ${actorId}::uuid AND org_unit_id = ${unitId}::uuid
      AND permission_code = 'LEGAL_REVIEW' FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM user_roles WHERE user_id = ${actorId}::uuid AND org_unit_id = ${unitId}::uuid
      AND role_code = 'APPROVER' FOR SHARE`;
    const { grantId, approverId } = await demoReviewerAccess(tx, actor);
    const rule = await tx.penaltyRule.findFirst({ where: { id, orgUnitId: unitId }, include: {
      current: { include: { review: true, demoVerification: true } },
    } });
    const row = await tx.violationCase.findFirst({ where: { id: input.caseId, orgUnitId: unitId } });
    if (!rule || !row) throw missing();
    if (await contributedToRule(tx, rule, actorId) || !await matchesDemoCase(tx, row)) throw refused();

    const receipt = await tx.penaltyRuleReceipt.findUnique({ where: { actorId_command_key: identity } });
    if (receipt) {
      if (receipt.requestHash !== requestHash) throw new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã yêu cầu đã dùng cho nội dung khác.");
      const verified = await tx.demoRuleVerification.findUnique({ where: { ruleId_revision: { ruleId: id, revision: receipt.revision } } });
      if (verified?.grantId !== grantId || verified.approverId !== approverId) throw refused();
      await lockWriteIdentity(tx, actor.id, actorId, unitId);
      return { ruleId: id, version: receipt.version, revision: receipt.revision, status: demoBasis.status, replayed: true };
    }

    if (rule.version !== input.expectedVersion || rule.currentRevision !== input.expectedRevision) {
      throw new IntakeError("CONFLICT_VERSION", "Căn cứ đã thay đổi. Vui lòng đối chiếu revision hiện hành.");
    }
    const { current } = rule;
    if (rule.archivedAt || current.demoVerification || current.review?.outcome === "NEEDS_CHANGES") throw invalidState();
    if (current.documentCode !== demoBasis.documentCode || current.citation !== demoBasis.citation || current.sourceUrl !== demoBasis.sourceUrl) {
      throw business("Nguồn và điều khoản của revision phải khớp gói căn cứ B0 đã chọn.");
    }
    const result = { ruleId: id, version: rule.version + 1, revision: rule.currentRevision };
    const verifiedAt = new Date();
    await tx.demoRuleVerification.create({ data: { ruleId: id, revision: result.revision, caseId: row.id,
      reviewerId: actorId, grantId, approverId, verifiedAt, basis: { ...demoBasis, sources: [...demoBasis.sources], title: current.title } } });
    await tx.penaltyRule.update({ where: { id }, data: { version: result.version } });
    await tx.auditLog.create({ data: {
      actorUserId: actorId, orgUnitId: unitId, effectiveRoleCode: "APPROVER", entityType: "PenaltyRule", entityId: id,
      action: "LEGAL_RULE_VERIFY_DEMO", requestId, reason: input.reason, oldVersion: rule.version, newVersion: result.version,
      afterJson: { caseId: row.id, revision: result.revision, reviewStatus: rule.reviewStatus, demoStatus: demoBasis.status, grantId, approverId },
    } });
    await tx.penaltyRuleReceipt.create({ data: { ...identity, ...result, requestHash } });
    await lockWriteIdentity(tx, actor.id, actorId, unitId);
    return { ...result, status: demoBasis.status, replayed: false };
  });
}
