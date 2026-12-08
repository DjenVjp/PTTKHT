import { createHash, randomBytes, randomUUID } from "node:crypto";
import { CITIZEN_REFERENCE_REGEX } from "../../shared/admin-codes";
import { getProjectProfile } from "../../shared/project-profile";
import type { RunAuthTransaction } from "../auth/repository";
import { lockCaseAuthorization, lockScopedCase, requireLiveCaseSession } from "../cases/authorization-lock";
import { business, caseAuthority, invalidState, lockCase, requireAuthority, requireCase, staleCase } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { missing, refused, type IntakeActor } from "../intake/repository";
import { requireCitizen, requireOwnedCase } from "../v2/ownership";
import { requireV2Staff } from "../v2/scope";
import { closeCompliedAction, type ComplianceCommand } from "./compliance-contract";
import { checkPayment, complianceAssignee, complianceDecision, complianceEnabled, hasPublishedEdition, publishedComplianceBlock } from "./compliance-context";
import { demoDecisionSelect, unverifiedDecision } from "./decision-demo-context";

const reused = () => new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
const staleRecord = () => new IntakeError("CONFLICT_VERSION", "Chứng từ đã thay đổi. Vui lòng đối chiếu lần ghi nhận hiện hành.");
const verifiedRequired = "Cần xác minh chứng từ hoàn thành toàn bộ nghĩa vụ trước khi đóng hồ sơ.";
const closureReason = "Đã xác minh hoàn thành toàn bộ nghĩa vụ chấp hành.";

export function writeCompliance(atomic: RunAuthTransaction, actor: IntakeActor, command: ComplianceCommand,
  key: string, requestId: string) {
  const v2 = getProjectProfile() === "v2";
  const paying = command.kind === "SUBMIT_V2_PAYMENT";
  const recording = command.kind === "RECORD_DEMO_COMPLIANCE";
  const closing = command.kind === closeCompliedAction;
  const role = recording ? "PROCESSOR" : "APPROVER";
  const receiptCommand = paying ? "RECORD_DEMO_COMPLIANCE" as const : command.kind;
  const identity = { actorId: actor.user.id, command: receiptCommand, key };
  const requestHash = createHash("sha256").update(JSON.stringify(command)).digest("hex");
  if (paying && !v2) throw missing();

  return atomic(async (tx) => {
    const requestedDecision = command.kind === "REVIEW_DEMO_COMPLIANCE" ?
      (await tx.complianceRecord.findUnique({ where: { id: command.recordId }, select: { decisionId: true } }))?.decisionId :
      closing ? command.input.decisionId : paying ? undefined : command.decisionId;
    const caseId = closing || paying ? command.caseId :
      requestedDecision && (await tx.sanctionDecision.findUnique({ where: { id: requestedDecision }, select: { caseId: true } }))?.caseId;
    if (!caseId) throw missing();

    let row;
    let subject;
    let decision;
    if (paying) {
      await requireCitizen(tx, actor);
      await requireOwnedCase(tx, actor, caseId);
      await lockCase(tx, caseId);
      decision = await tx.sanctionDecision.findFirst({ where: { caseId, status: "ISSUED" }, select: demoDecisionSelect });
      if (decision) {
        await tx.$queryRaw`SELECT id FROM sanction_decisions WHERE id = ${decision.id}::uuid FOR UPDATE`;
      }
      await lockCaseAuthorization(tx, actor, actor.user.orgUnit.id);
      subject = await requireCitizen(tx, actor);
      const owned = await requireOwnedCase(tx, actor, caseId);
      row = { ...owned.row, assignments: [] };
      if (row.status !== "AWAITING_COMPLIANCE" && row.status !== "CLOSED_COMPLIED") throw invalidState();
      if (!decision?.demoIssuance?.v2TemplateId || decision.demoIssuance.recordId !== owned.link.recordId) {
        throw business("Cần quyết định mô phỏng đã giao khớp biên bản của bạn.");
      }
    } else {
      if (!requestedDecision) throw missing();
      const scoped = await lockScopedCase(tx, actor, caseId, role);
      await tx.$queryRaw`SELECT id FROM sanction_decisions WHERE id = ${requestedDecision}::uuid AND case_id = ${caseId}::uuid FOR UPDATE`;
      await lockCaseAuthorization(tx, actor, scoped.orgUnitId, { approver: !recording });
      await requireLiveCaseSession(tx, actor);
      row = await requireCase(tx, actor, caseId, [role]);
      if (v2) await requireV2Staff(tx, actor, row.orgUnitId);
      if (!await complianceAssignee(tx, actor, row, role, closing)) throw refused();
      if (!await complianceEnabled(tx, row, actor.user.id)) throw unverifiedDecision();
      decision = await tx.sanctionDecision.findFirst({ where: { id: requestedDecision, caseId }, select: demoDecisionSelect });
      if (v2 && command.kind === "REVIEW_DEMO_COMPLIANCE" && command.input.outcome !== "VERIFIED") throw invalidState();
      if (v2 && decision && !decision.demoIssuance?.v2TemplateId) throw unverifiedDecision();
    }
    if (!decision) throw missing();
    const decisionId = decision.id;
    const checkSession = () => paying ? requireCitizen(tx, actor) : requireLiveCaseSession(tx, actor);
    const checkAuthority = async () => paying || recording ? null :
      requireAuthority(await caseAuthority(tx, actor.user.id, row.orgUnitId), "ISSUE_DECISION");
    const authority = await checkAuthority();

    const complianceStatus = recording || paying ? "RECORDED" :
      command.kind === "REVIEW_DEMO_COMPLIANCE" ? command.input.outcome : "VERIFIED";
    const reply = (recordId: string, version: number, replayed: boolean) => ({
      id: row.id, caseNumber: row.caseNumber, status: closing ? "CLOSED_COMPLIED" as const : "AWAITING_COMPLIANCE" as const,
      version, decisionId, recordId, complianceStatus, replayed,
    });
    const details = subject ? complianceDecision(row, decision) : null;
    if (subject && (details?.driverReference !== subject.reference || details.driverNameMock !== subject.displayNameMock)) throw missing();
    const previous = await tx.caseCommandReceipt.findUnique({ where: { actorId_command_key: identity },
      select: { caseId: true, requestHash: true, resultVersion: true, resultComplianceId: true } });
    if (previous) {
      if (previous.caseId !== caseId || previous.requestHash !== requestHash) throw reused();
      if (!previous.resultComplianceId || (closing && (row.status !== "CLOSED_COMPLIED" || row.version !== previous.resultVersion))) {
        throw refused();
      }
      await checkSession();
      await checkAuthority();
      return reply(previous.resultComplianceId, previous.resultVersion, true);
    }

    if (row.status !== "AWAITING_COMPLIANCE") throw invalidState();
    if (row.version !== command.input.expectedVersion) throw staleCase();
    if (decision.version !== command.input.expectedDecisionVersion) {
      throw new IntakeError("CONFLICT_VERSION", "Quyết định đã thay đổi. Vui lòng tải lại.");
    }
    const decisionFacts = details ?? complianceDecision(row, decision);
    const current = await tx.complianceRecord.findFirst({ where: { decisionId }, orderBy: { revision: "desc" },
      include: { review: true } });
    const now = new Date();
    let recordId: string;
    let revision: number;
    let reason: string | null = null;
    if (command.kind === "RECORD_DEMO_COMPLIANCE" || command.kind === "SUBMIT_V2_PAYMENT") {
      if ((paying && current) || (v2 && current) || current?.review?.outcome === "VERIFIED") throw invalidState();
      const { receiptCode, paidAt, paidAmount, notes } = command.kind === "SUBMIT_V2_PAYMENT" ? {
        receiptCode: /^[A-Z0-9-]+$/.test(row.caseNumber)
          ? "BL-HN-" + row.caseNumber
          : "BL-HN-" + randomBytes(8).toString("hex").toUpperCase(),
        paidAt: now, paidAmount: decisionFacts.fineAmount, notes: "Nộp phạt theo quyết định đã giao.",
      } : command.input;
      checkPayment(decisionFacts, { paidAt, paidAmount }, now);
      let recordedById = actor.user.id;
      if (v2 && recording) {
        const issuanceRecordId = decision.demoIssuance?.recordId;
        if (!issuanceRecordId) throw unverifiedDecision();
        const existingLink = await tx.v2CitizenCaseLink.findUnique({
          where: { caseId },
          select: {
            recordId: true,
            citizen: { select: { orgUnitId: true, reference: true, displayNameMock: true, userId: true } },
          },
        });
        let payerUserId = existingLink
          && existingLink.recordId === issuanceRecordId
          && existingLink.citizen.orgUnitId === row.orgUnitId
          && existingLink.citizen.reference === decisionFacts.driverReference
          && existingLink.citizen.displayNameMock === decisionFacts.driverNameMock
          ? existingLink.citizen.userId
          : null;
        if (!payerUserId) {
          if (existingLink) {
            throw business("Thông tin người điều khiển đã gắn với hồ sơ không khớp quyết định.");
          }
          if (!CITIZEN_REFERENCE_REGEX.test(decisionFacts.driverReference)) {
            throw business("Mã người điều khiển trên biên bản phải theo định dạng ND-HN-... hoặc DEMO-V2-... để ghi nhận nộp phạt.");
          }
          let citizen = await tx.v2Citizen.findUnique({
            where: { reference: decisionFacts.driverReference },
            select: { id: true, orgUnitId: true, displayNameMock: true, userId: true },
          });
          if (citizen && (citizen.orgUnitId !== row.orgUnitId || citizen.displayNameMock !== decisionFacts.driverNameMock)) {
            throw business("Thông tin người điều khiển trên biên bản chưa khớp bản ghi mô phỏng trong đơn vị.");
          }
          if (!citizen || !citizen.userId) {
            const payerUser = await tx.user.create({
              data: {
                username: "sim.payer." + randomBytes(8).toString("hex"),
                passwordHash: "!" + randomBytes(24).toString("hex"),
                displayNameMock: decisionFacts.driverNameMock,
                orgUnitId: row.orgUnitId,
                sourceType: "SIMULATED",
                active: true,
              },
              select: { id: true },
            });
            citizen = citizen
              ? await tx.v2Citizen.update({
                where: { id: citizen.id },
                data: { userId: payerUser.id },
                select: { id: true, orgUnitId: true, displayNameMock: true, userId: true },
              })
              : await tx.v2Citizen.create({
                data: {
                  id: randomUUID(),
                  reference: decisionFacts.driverReference,
                  displayNameMock: decisionFacts.driverNameMock,
                  orgUnitId: row.orgUnitId,
                  userId: payerUser.id,
                },
                select: { id: true, orgUnitId: true, displayNameMock: true, userId: true },
              });
          }
          if (!citizen.userId || citizen.userId === actor.user.id) {
            throw business("Không thể xác định định danh người nộp mô phỏng hợp lệ.");
          }
          await tx.v2CitizenCaseLink.create({
            data: {
              caseId,
              citizenId: citizen.id,
              recordId: issuanceRecordId,
              linkedById: actor.user.id,
              caseVersion: row.version,
            },
          });
          payerUserId = citizen.userId;
        }
        recordedById = payerUserId;
      }
      const record = await tx.complianceRecord.create({ data: { decisionId, revision: (current?.revision ?? 0) + 1,
        receiptCode, paidAt, paidAmount, notes, recordedAt: now, recordedById },
        select: { id: true, revision: true } });
      recordId = record.id;
      revision = record.revision;
    } else {
      const expectedId = command.kind === "REVIEW_DEMO_COMPLIANCE" ? command.recordId : command.input.recordId;
      if (closing && current?.review?.outcome !== "VERIFIED") throw business(verifiedRequired);
      if (!current || current.id !== expectedId || current.revision !== command.input.expectedRevision) throw staleRecord();
      checkPayment(decisionFacts, current, now);
      recordId = current.id;
      revision = current.revision;
      if (command.kind === "REVIEW_DEMO_COMPLIANCE") {
        if (current.recordedById === actor.user.id) {
          throw new IntakeError("FORBIDDEN", "Người ghi nhận không được tự xác minh hoặc từ chối chứng từ.");
        }
        if (current.review) throw invalidState();
        reason = command.input.outcome === "REJECTED" ? command.input.reason : null;
        await tx.complianceReview.create({ data: { recordId, outcome: command.input.outcome,
          reason, reviewedAt: now, reviewedById: actor.user.id } });
      } else if (await hasPublishedEdition(tx, caseId)) {
        throw new IntakeError("PUBLICATION_POLICY_UNVERIFIED", publishedComplianceBlock);
      }
    }

    const status = closing ? "CLOSED_COMPLIED" : "AWAITING_COMPLIANCE";
    const updated = await tx.violationCase.updateMany({
      where: { id: caseId, orgUnitId: row.orgUnitId, version: row.version, status: row.status },
      data: { status, version: { increment: 1 }, ...(closing && { closedAt: now, closureReason }) },
    });
    if (updated.count !== 1) throw staleCase();
    if (closing) {
      const ended = await tx.caseAssignment.updateMany({ where: { caseId, endedAt: null }, data: { endedAt: now } });
      if (ended.count !== row.assignments.length) throw staleCase();
    }
    const version = row.version + 1;
    const stored = await tx.caseCommandReceipt.createMany({ skipDuplicates: true, data: { ...identity, requestHash,
      caseId, resultVersion: version, resultStatus: status, resultComplianceId: recordId } });
    if (stored.count !== 1) throw reused();
    await tx.auditLog.create({ data: { actorUserId: actor.user.id, orgUnitId: row.orgUnitId,
      effectiveRoleCode: paying ? null : role, entityType: "ViolationCase", entityId: caseId, action: command.kind, requestId, reason,
      oldVersion: row.version, newVersion: version, beforeJson: { status: row.status },
      afterJson: { status, decisionId, recordId, revision, complianceStatus, authorityProfileId: authority?.id ?? null,
        ...(subject && { citizenId: subject.id, fineAmount: decisionFacts.fineAmount }),
        ...(closing && { closedAt: now.toISOString(), endedAssignmentIds: row.assignments.map(({ id }) => id) }) },
    } });
    await checkSession();
    await checkAuthority();
    return reply(recordId, version, false);
  });
}
