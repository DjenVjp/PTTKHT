import { randomUUID } from "node:crypto";
import type { AuthDb, RunAuthTransaction } from "../../../src/modules/auth/repository";
import { createCaseService } from "../../../src/modules/cases/service";
import { createIntakeService } from "../../../src/modules/intake/service";
import type { IntakeActor } from "../../../src/modules/intake/repository";
import { createNoticeService } from "../../../src/modules/notifications/service";
import { writeCompliance } from "../../../src/modules/proceedings/compliance";
import { createDecisionDraftService } from "../../../src/modules/proceedings/decision-draft-service";
import { writeDemoDecision } from "../../../src/modules/proceedings/decision";
import { createVerificationService } from "../../../src/modules/verification/service";
import { linkCitizen } from "../../../src/modules/v2/citizen";
import { citizens, type Fixture } from "./catalog";
import { fixtureEvidence } from "./evidence";

const key = () => randomUUID();
const reason = "Đã đối chiếu biển số, địa điểm và ảnh ghi nhận.";
const basisSourceByType: Record<string, string> = {
  "DEMO-B2-SPEED": "Điểm a khoản 3 Điều 6 Nghị định 168/2024/NĐ-CP",
  "HN-CAR-SPEED": "Điểm đ khoản 5 Điều 6 Nghị định 168/2024/NĐ-CP",
  "HN-CAR-LANE": "Điểm b khoản 5 Điều 6 Nghị định 168/2024/NĐ-CP",
  "HN-CAR-PARK": "Điểm e khoản 3 Điều 6 Nghị định 168/2024/NĐ-CP",
  "HN-CAR-BELT": "Điểm k khoản 3 Điều 6 Nghị định 168/2024/NĐ-CP",
  "HN-MOTO-HELMET": "Điểm h khoản 2 Điều 7 Nghị định 168/2024/NĐ-CP",
  "HN-MOTO-WRONG": "Điểm a khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP",
  "HN-MOTO-SPEED": "Điểm b khoản 4 Điều 7 Nghị định 168/2024/NĐ-CP",
  "HN-EBIKE-HELMET": "Điểm h khoản 2 Điều 7 Nghị định 168/2024/NĐ-CP",
  "HN-EBIKE-SPEED": "Điểm b khoản 4 Điều 7 Nghị định 168/2024/NĐ-CP",
  "V2-OTHER": "Điểm b khoản 9 Điều 6 / điểm c khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP",
};

async function prepareEvent(db: AuthDb, atomic: RunAuthTransaction, fixture: Fixture, index: number, actor: IntakeActor) {
  const camera = await db.cameraSource.findUniqueOrThrow({ where: { code: fixture.cameraCode } });
  const intake = createIntakeService(db, atomic);
  const verification = createVerificationService(atomic);
  const request = key();
  let event = await db.cameraEvent.findFirst({ where: { cameraSourceId: camera.id, sourceEventKey: fixture.key },
    select: { id: true, version: true, status: true } });
  event ??= await intake.create(actor, {
    cameraSourceId: camera.id, sourceEventKey: fixture.key, plateObserved: fixture.plate, vehicleTypeObserved: fixture.vehicleType,
    locationText: fixture.location, occurredAt: fixture.occurredAt, detectedAt: new Date(+fixture.occurredAt + (2 + index % 5) * 60_000),
    metadata: { missingEvidenceReason: "Ảnh tổng hợp được lưu ở bước tiếp nhận." },
  }, key(), request);
  let evidence = await db.evidenceFile.findFirst({ where: { eventId: event.id }, select: { id: true } });
  if (!evidence) {
    const upload = await intake.upload(actor, event.id, event.version, fixture.occurredAt, await fixtureEvidence(fixture, index), request);
    evidence = upload.evidence;
    event.version = upload.version;
  }
  if (event.status === "RECEIVED") event = await verification.start(actor, event.id, event.version, request);
  if (event.status === "VERIFYING") {
    const violation = await db.violationType.findUniqueOrThrow({ where: { code: fixture.typeCode } });
    event = await verification.submit(actor, event.id, {
      result: "VERIFIED", expectedVersion: event.version, violationTypeId: violation.id, reason,
      duplicateResolutionReason: "Đã đối chiếu thời điểm và bản ghi riêng của từng lần vi phạm.",
    }, request);
  }
  return { event, evidence };
}

async function finishDecision(db: AuthDb, atomic: RunAuthTransaction, actor: IntakeActor, fixture: Fixture,
  caseId: string, recordId: string, evidenceId: string, request: string, citizenSession: () => Promise<IntakeActor>) {
  const decisions = createDecisionDraftService(atomic);
  const readCase = () => db.violationCase.findUniqueOrThrow({ where: { id: caseId }, select: { version: true, orgUnitId: true, status: true } });
  const caseRow = await readCase();
  const existing = await db.sanctionDecision.findFirst({ where: { caseId }, select: { id: true, status: true, version: true } });
  const draft = existing ?? await decisions.write(actor, caseId, {
    command: "CREATE_DECISION_DRAFT", expectedCaseVersion: caseRow.version, content: "Đề xuất xử lý sau khi đối chiếu biên bản.",
    notes: null, proceedingRef: { recordId, revision: 1 }, evidenceIds: [evidenceId],
  }, key(), request);
  const decisionId = "decisionId" in draft ? draft.decisionId : draft.id;
  if (draft.status === "DRAFT") await decisions.write(actor, decisionId, {
    command: "SUBMIT_DECISION_DRAFT", expectedVersion: draft.version, expectedCaseVersion: (await readCase()).version,
  }, key(), request);
  const current = await db.sanctionDecision.findUniqueOrThrow({ where: { id: decisionId }, select: { status: true, version: true } });
  if (current.status === "PENDING_APPROVAL") {
    const template = await db.v2DecisionTemplate.findUniqueOrThrow({ where: { orgUnitId: caseRow.orgUnitId } });
    await writeDemoDecision(atomic, actor, decisionId, { kind: "ISSUE_DEMO_DECISION", input: {
      expectedVersion: current.version, expectedCaseVersion: (await readCase()).version, penaltyRuleId: template.id,
      penaltyRuleRevision: template.revision, proceedingRecordId: recordId, proceedingRevision: 1,
      driverReference: citizens[fixture.citizenIndex].reference,
    } }, key(), request);
  }
  const issuance = await db.demoDecisionIssuance.findUniqueOrThrow({ where: { decisionId }, include: { delivery: true } });
  const { version } = await db.sanctionDecision.findUniqueOrThrow({ where: { id: decisionId }, select: { version: true } });
  if (!issuance.delivery) await writeDemoDecision(atomic, actor, decisionId, { kind: "RECORD_DEMO_DECISION_DELIVERY", input: {
    expectedCaseVersion: (await readCase()).version, expectedVersion: version, receiptConfirmed: true, notes: null,
  } }, key(), request);
  if (fixture.stage !== "CLOSED_COMPLIED" || (await readCase()).status === "CLOSED_COMPLIED") return;

  let payment = await db.complianceRecord.findFirst({ where: { decisionId } });
  if (!payment) {
    const saved = await writeCompliance(atomic, await citizenSession(), { kind: "SUBMIT_V2_PAYMENT", caseId,
      input: { expectedVersion: (await readCase()).version, expectedDecisionVersion: version } }, key(), request);
    payment = await db.complianceRecord.findUniqueOrThrow({ where: { id: saved.recordId } });
  }
  if (!await db.complianceReview.findUnique({ where: { recordId: payment.id } })) await writeCompliance(atomic, actor, {
    kind: "REVIEW_DEMO_COMPLIANCE", recordId: payment.id, input: {
      expectedVersion: (await readCase()).version, expectedDecisionVersion: version, expectedRevision: payment.revision, outcome: "VERIFIED",
    },
  }, key(), request);
  await writeCompliance(atomic, actor, { kind: "CLOSE_COMPLIED", caseId, input: {
    action: "CLOSE_COMPLIED", expectedVersion: (await readCase()).version, expectedDecisionVersion: version,
    decisionId, recordId: payment.id, expectedRevision: payment.revision,
  } }, key(), request);
}

export async function seedFixture(db: AuthDb, atomic: RunAuthTransaction, fixture: Fixture, index: number,
  staffSession: () => Promise<IntakeActor>, citizenSession: () => Promise<IntakeActor>) {
  const prior = await db.violationCase.findFirst({ where: { event: { sourceEventKey: fixture.key, cameraSource: { code: fixture.cameraCode } } },
    select: { id: true } });
  if (prior && await db.auditLog.findFirst({ where: { entityId: prior.id, action: "SEED_DEMO_CASE_READY" }, select: { id: true } })) return false;

  const actor = await staffSession();
  const request = key();
  const { event, evidence } = await prepareEvent(db, atomic, fixture, index, actor);
  const cases = createCaseService(db, atomic);
  const notices = createNoticeService(atomic);
  const original = await db.violationCase.findUnique({ where: { eventId: event.id }, select: { id: true, version: true, status: true } });
  let row = original ?? await cases.create(actor, event.id, event.version, key(), request);
  const { id } = row;
  const { caseNumber } = await db.violationCase.findUniqueOrThrow({ where: { id }, select: { caseNumber: true } });
  switch (fixture.stage) {
    case "NEW":
      break;
    default: {
      if (row.status === "NEW") row = await cases.transition(actor, id, { action: "SUBMIT_REVIEW", expectedVersion: row.version }, key(), request);
      if (row.status === "PENDING_APPROVAL" && fixture.stage === "RETURNED_FOR_VERIFICATION") {
        await cases.transition(actor, id, { action: "RETURN_FOR_VERIFICATION", expectedVersion: row.version,
          reason: "Đối chiếu thêm vị trí và góc ghi nhận trước khi duyệt." }, key(), request);
        break;
      }
      if (fixture.stage === "PENDING_APPROVAL" || fixture.stage === "RETURNED_FOR_VERIFICATION") break;
      if (row.status === "PENDING_APPROVAL") row = await cases.transition(actor, id,
        { action: "APPROVE_CASE", expectedVersion: row.version }, key(), request);
      if (fixture.stage === "NOTIFICATION_PENDING") break;
      if (row.status === "NOTIFICATION_PENDING") {
        let notice = await db.notice.findFirst({ where: { caseId: id }, select: { id: true, version: true, status: true } });
        notice ??= await notices.create(actor, id, {
          recipientCode: "DEMO-DESK",
          content: `Mời người điều khiển đến Bộ phận Một cửa — Phòng CSGT - Công an TP. Hà Nội để đối chiếu hồ sơ ${caseNumber} và hình ảnh vi phạm.`,
          expectedVersion: row.version,
        }, request);
        if (notice.status === "DRAFT") notice = await notices.command(actor, notice.id, "SUBMIT_NOTICE", { expectedVersion: notice.version }, request);
        if (notice.status === "PENDING_APPROVAL") notice = await notices.command(actor, notice.id, "APPROVE_NOTICE", { expectedVersion: notice.version }, request, key());
        if (notice.status === "APPROVED") notice = await notices.command(actor, notice.id, "ISSUE_NOTICE", { expectedVersion: notice.version }, request, key());
        const delivery = await notices.command(actor, notice.id, "RECORD_DISPATCH", { expectedVersion: notice.version,
          channel: index % 2 === 0 ? "SIMULATED_IN_PERSON" : "SIMULATED_POST", outcome: "SUCCESS", referenceMock: "TB-HN-" + caseNumber,
        }, request, key());
        row = { id, ...delivery.case };
      }
      if (fixture.stage === "AWAITING_CONTACT") break;
      if (row.status === "AWAITING_CONTACT") row = await cases.transition(actor, id, {
        action: "START_RESOLUTION", expectedVersion: row.version,
        contact: { channel: "SIMULATED_DESK", outcome: "RESPONSE_RECORDED", referenceMock: "LH-HN-" + caseNumber },
      }, key(), request);
      if (row.status === "UNDER_RESOLUTION") {
        const citizen = citizens[fixture.citizenIndex];
        const priorRecord = await db.proceedingRecord.findFirst({ where: { caseId: id, kind: "PROCEDURE_DRAFT" }, select: { id: true } });
        const recordId = priorRecord?.id ?? (await cases.writeInternalDraft(actor, id, { input: {
          kind: "INTERNAL_DRAFT", expectedVersion: row.version, procedureCode: "REVIEW_CASE_MATERIALS", referenceMock: "BB-HN-" + caseNumber,
          content: "Đã đối chiếu lời trình bày của người điều khiển với ảnh ghi nhận.", notes: null,
          basisSource: basisSourceByType[fixture.typeCode] ?? "Nghị định 168/2024/NĐ-CP",
          workDetails: null, evidenceIds: [evidence.id],
        } }, key(), request)).recordId;
        if (!await db.procedureDraftConfirmation.findUnique({ where: { recordId } })) {
          const { version } = await db.violationCase.findUniqueOrThrow({ where: { id }, select: { version: true } });
          await cases.confirmInternalDraft(actor, id, recordId, {
            expectedVersion: version, expectedRevision: 1, driverNameMock: citizen.name, driverReference: citizen.reference,
            driverIdentification: "Đối chiếu người điều khiển có mặt tại buổi làm việc.",
            driverPresentAndCooperating: true, preparedAtLocation: "Bộ phận Một cửa — Phòng CSGT - Công an TP. Hà Nội",
            preparationReason: "Lập biên bản tại điểm tiếp nhận sau khi xem ảnh.",
            driverStatement: "Đã xem ảnh và đọc lại nội dung biên bản.", preparerSigned: true, driverSigned: true, copyDelivered: true,
          }, key(), request);
        }
        const { version } = await db.violationCase.findUniqueOrThrow({ where: { id }, select: { version: true } });
        await linkCitizen(atomic, actor, id, { expectedVersion: version, reference: citizen.reference }, request);
      }
      if (fixture.stage === "AWAITING_COMPLIANCE" || fixture.stage === "CLOSED_COMPLIED") {
        const link = await db.v2CitizenCaseLink.findUniqueOrThrow({ where: { caseId: id } });
        await finishDecision(db, atomic, actor, fixture, id, link.recordId, evidence.id, request, citizenSession);
      }
    }
  }

  const saved = await db.violationCase.findUniqueOrThrow({ where: { id }, select: { status: true, orgUnitId: true } });
  if (saved.status !== fixture.stage && !(fixture.stage === "AWAITING_COMPLIANCE" && saved.status === "CLOSED_COMPLIED")) {
    throw new Error(fixture.key + ": trạng thái hồ sơ khác kịch bản (" + saved.status + ").");
  }
  await db.auditLog.create({ data: {
    orgUnitId: saved.orgUnitId, entityType: "ViolationCase", entityId: id, action: "SEED_DEMO_CASE_READY", requestId: request,
    afterJson: { fixture: fixture.key, status: saved.status },
  } });
  return true;
}
