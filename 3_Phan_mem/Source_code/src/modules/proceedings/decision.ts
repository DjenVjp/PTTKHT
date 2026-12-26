import { createHash } from "node:crypto";
import type { RunAuthTransaction } from "../auth/repository";
import { lockCaseAuthorization, lockScopedCase, requireLiveCaseSession } from "../cases/authorization-lock";
import { assigned, business, caseAuthority, invalidState, isEligiblePerson, requireAuthority, requireCase, staleCase } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { missing, refused, type IntakeActor } from "../intake/repository";
import { getProjectProfile } from "../../shared/project-profile";
import { verificationStamp } from "../../shared/demo-decision";
import { type DeliverDecisionInput, type IssueDecisionInput } from "./contract";
import { demoDecisionEnabled, demoDecisionSelect, demoIssueContext, unverifiedDecision, type DemoDeliverySnapshot, type DemoIssuedSnapshot } from "./decision-demo-context";

type Command = { kind: "ISSUE_DEMO_DECISION"; input: IssueDecisionInput } |
  { kind: "RECORD_DEMO_DECISION_DELIVERY"; input: DeliverDecisionInput };
const conflict = () => new IntakeError("CONFLICT_VERSION", "Quyết định đã thay đổi. Vui lòng đối chiếu bản hiện hành.");
const reused = () => new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");

export function writeDemoDecision(atomic: RunAuthTransaction, actor: IntakeActor, id: string,
  command: Command, key: string, requestId: string) {
  const { input } = command;
  const identity = { actorId: actor.user.id, command: command.kind, key };
  const requestHash = createHash("sha256").update(JSON.stringify({ id, command })).digest("hex");
  return atomic(async (tx) => {
    const ref = await tx.sanctionDecision.findUnique({ where: { id }, select: { caseId: true } });
    if (!ref) throw missing();
    const scoped = await lockScopedCase(tx, actor, ref.caseId, "APPROVER");
    await tx.$queryRaw`SELECT id FROM sanction_decisions WHERE id = ${id}::uuid FOR UPDATE`;
    const v2 = getProjectProfile() === "v2";
    const configured = "expectedCaseVersion" in input && await demoDecisionEnabled(tx, ref.caseId, actor.user.id);
    if (configured && !v2 && "penaltyRuleRevision" in input) {
      await tx.$queryRaw`SELECT id FROM penalty_rules WHERE id = ${input.penaltyRuleId}::uuid
        AND org_unit_id = ${scoped.orgUnitId}::uuid FOR SHARE`;
    }
    await lockCaseAuthorization(tx, actor, scoped.orgUnitId, { approver: true });
    await requireLiveCaseSession(tx, actor);
    const row = await requireCase(tx, actor, ref.caseId, ["APPROVER"]);
    if (assigned(row, "APPROVER") !== actor.user.id || !await isEligiblePerson(tx, row.orgUnitId, "APPROVER", actor.user.id)) throw refused();
    const authority = requireAuthority(await caseAuthority(tx, actor.user.id, row.orgUnitId), "ISSUE_DECISION");
    if ("authorityProfileId" in input && authority.id !== input.authorityProfileId) throw refused();
    const decision = await tx.sanctionDecision.findFirst({ where: { id, caseId: row.id }, select: demoDecisionSelect });
    if (!decision) throw missing();

    if (!configured) {
      if (command.kind === "RECORD_DEMO_DECISION_DELIVERY") throw unverifiedDecision();
      if (decision.version !== input.expectedVersion) throw conflict();
      if (row.status !== "UNDER_RESOLUTION" || decision.status !== "PENDING_APPROVAL") throw invalidState();
      if ("recordIds" in input && input.recordIds.length && await tx.proceedingRecord.count({
        where: { id: { in: input.recordIds }, caseId: row.id },
      }) !== input.recordIds.length) throw business("Tham chiếu bản ghi giải quyết không hợp lệ với hồ sơ.");
      throw unverifiedDecision();
    }

    const issued = decision.demoIssuance;
    if (issued && (issued.issuedById !== actor.user.id || issued.authorityId !== authority.id)) throw refused();
    const receipt = await tx.sanctionDecisionReceipt.findUnique({ where: { actorId_command_key: identity },
      select: { decisionId: true, status: true, version: true, revision: true, caseVersion: true, requestHash: true } });
    if (receipt) {
      const { requestHash: previousHash, ...result } = receipt;
      if (previousHash !== requestHash) throw reused();
      await requireLiveCaseSession(tx, actor);
      return { ...result, replayed: true };
    }
    if (decision.version !== input.expectedVersion) throw conflict();
    if ("expectedCaseVersion" in input && row.version !== input.expectedCaseVersion) throw staleCase();
    const revision = decision.submittedRevision;
    const now = new Date();
    const account = await tx.user.findUniqueOrThrow({ where: { id: actor.user.id },
      select: { displayNameMock: true, orgUnit: { select: { name: true } } } });
    const issuing = command.kind === "ISSUE_DEMO_DECISION";
    const version = decision.version + Number(issuing);
    const caseVersion = row.version + Number(issuing);

    let afterJson;
    if (issuing) {
      if (row.status !== "UNDER_RESOLUTION" || decision.status !== "PENDING_APPROVAL" || issued || !revision) throw invalidState();
      if (!("penaltyRuleRevision" in input)) throw unverifiedDecision();
      const details = await demoIssueContext(tx, row, decision, input);
      const { number } = details;
      const snapshot: DemoIssuedSnapshot = { ...details, issuerName: account.displayNameMock,
        orgUnitName: account.orgUnit.name, watermark: verificationStamp };
      const basisRef = v2 ? { v2TemplateId: details.basis.ruleId }
        : { ruleId: details.basis.ruleId, ruleRevision: details.basis.revision };
      await tx.demoDecisionIssuance.create({ data: { decisionId: id, number, ...basisRef,
        recordId: details.proceeding.id, authorityId: authority.id,
        issuedById: actor.user.id, issuedAt: now, snapshot } });
      await tx.sanctionDecision.update({ where: { id }, data: { status: "ISSUED", version } });
      await tx.violationCase.update({ where: { id: row.id }, data: { status: "AWAITING_COMPLIANCE", version: caseVersion } });
      afterJson = { number, caseStatus: "AWAITING_COMPLIANCE", ...basisRef,
        recordId: details.proceeding.id, proceedingRevision: details.proceeding.revision };
    } else {
      if (row.status !== "AWAITING_COMPLIANCE" || decision.status !== "ISSUED" || !issued || issued.delivery || !revision) throw invalidState();
      if (now < issued.issuedAt) throw business("Thời điểm nhận phải sau hoặc bằng thời điểm ban hành.");
      const details = issued.snapshot as unknown as DemoIssuedSnapshot;
      const dueAt = new Date(now.getTime() + details.basis.complianceDays * 86_400_000).toISOString();
      const snapshot: DemoDeliverySnapshot = { deliveredBy: account.displayNameMock, driverNameMock: details.driverNameMock,
        driverReference: details.driverReference, location: details.proceeding.location,
        receiptConfirmed: command.input.receiptConfirmed, notes: command.input.notes, dueAt };
      await tx.demoDecisionDelivery.create({ data: { decisionId: id, deliveredById: actor.user.id, receivedAt: now, snapshot } });
      afterJson = { number: issued.number, receivedAt: now.toISOString(), dueAt };
    }

    const result = { decisionId: id, status: "ISSUED" as const, version, revision, caseVersion };
    await tx.auditLog.create({ data: {
      actorUserId: actor.user.id, orgUnitId: row.orgUnitId, effectiveRoleCode: "APPROVER", entityType: "SanctionDecision",
      entityId: id, action: command.kind, requestId, oldVersion: decision.version, newVersion: version,
      beforeJson: { status: decision.status, caseStatus: row.status, caseVersion: row.version },
      afterJson: { ...afterJson, caseId: row.id, status: result.status, caseVersion },
    } });
    const stored = await tx.sanctionDecisionReceipt.createMany({ data: { ...identity, ...result, requestHash }, skipDuplicates: true });
    if (stored.count !== 1) throw reused();
    await requireLiveCaseSession(tx, actor);
    return { ...result, replayed: false };
  });
}
