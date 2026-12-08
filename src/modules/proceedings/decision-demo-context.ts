import { z } from "zod";
import type { Prisma } from "../../../.local/prisma-client/client";
import type { AuthDb } from "../auth/repository";
import { business, type StoredCase } from "../cases/policy";
import { IntakeError } from "../intake/errors";
import { getProjectProfile } from "../../shared/project-profile";
import { validateVietnamPlate } from "../../shared/vietnam-plate";
import { isV2Case } from "../v2/scope";
import { demoBasis, demoCaseBound, demoQaEnabled, matchesDemoCase } from "../legal/demo-basis";
import { intactCaseEvidence } from "./case-evidence";
import { proceedingCaseFacts } from "./confirmations";
import { decisionBlocked, type DemoIssueInput } from "./contract";

export const unverifiedDecision = () => new IntakeError("LEGAL_RULE_UNVERIFIED", decisionBlocked);
const missingDemoBasis = () => new IntakeError("LEGAL_RULE_UNVERIFIED", "Hồ sơ chưa có căn cứ được chấp nhận cho mô phỏng QA.");
const v2BasisBlocked = () => new IntakeError("LEGAL_RULE_UNVERIFIED",
  "Chỉ ban hành theo gói B0 đã duyệt. Cần bản ghi ô tô mô phỏng lúc 09:00 ngày 12/10/2026, nguồn V2 B0 và kết luận đúng hành vi.");

export async function demoDecisionEnabled(db: AuthDb, caseId: string, actorId?: string) {
  return getProjectProfile() === "v2"
    ? isV2Case(db, caseId, actorId)
    : demoCaseBound(caseId) && await demoQaEnabled(db);
}

export async function v2DecisionEligible(db: AuthDb, row: StoredCase) {
  try {
    await v2DecisionBasis(db, row);
    return true;
  } catch (error) {
    if (error instanceof IntakeError) return false;
    throw error;
  }
}

async function v2DecisionBasis(db: AuthDb, row: StoredCase, input?: DemoIssueInput) {
  const workflow = await db.v2WorkflowCase.findUnique({
    where: { caseId: row.id }, select: { staff: { select: { userId: true, orgUnitId: true } } },
  });
  const plateCheck = validateVietnamPlate(row.plateObserved, "CAR", { allowLegacySimV2: true });
  if (!workflow || workflow.staff.orgUnitId !== row.orgUnitId || row.sourceType !== "SIMULATED" ||
    row.vehicleTypeObserved !== demoBasis.vehicleType || row.occurredAt.toISOString() !== demoBasis.occurredAt ||
    !plateCheck.valid) throw v2BasisBlocked();
  const [event, violation, template] = await Promise.all([
    db.cameraEvent.findFirst({ where: { id: row.eventId, orgUnitId: row.orgUnitId, sourceType: "SIMULATED",
      createdById: workflow.staff.userId, cameraSource: { code: "V2-B0", sourceType: "SIMULATED" } }, select: { id: true } }),
    db.violationType.findFirst({ where: { id: row.violationTypeId, code: demoBasis.violationCode }, select: { id: true } }),
    db.v2DecisionTemplate.findUnique({ where: { orgUnitId: row.orgUnitId } }),
  ]);
  if (!event || !violation || !template) throw v2BasisBlocked();
  if (input && (input.penaltyRuleId !== template.id || input.penaltyRuleRevision !== template.revision)) {
    throw new IntakeError("CONFLICT_VERSION", "Mẫu B0 không khớp bản xem trước. Hãy tải lại quyết định.");
  }
  return { kind: "V2_B0" as const, ...checkedBasis(template.basis, template.title, v2BasisBlocked),
    ruleId: template.id, revision: template.revision, title: template.title };
}

function checkedBasis(raw: Prisma.JsonValue, title: string, unavailable = missingDemoBasis) {
  const parsed = z.object({ sources: z.array(z.string()), title: z.string() }).passthrough().safeParse(raw);
  if (!parsed.success) throw unavailable();
  const { title: storedTitle, sources, ...stored } = parsed.data;
  if (Object.entries(demoBasis).some(([key, value]) => key !== "sources" && stored[key] !== value) ||
    sources.join("\n") !== demoBasis.sources.join("\n") || storedTitle !== title) throw unavailable();
  return { ...demoBasis, sources };
}

export const demoDecisionSelect = {
  id: true, version: true, status: true, currentRevision: true, submittedRevision: true, sourceType: true,
  submitted: { select: {
    content: true, proceedingRecordId: true, proceedingRevision: true,
    evidence: { select: { evidenceId: true } },
  } },
  demoIssuance: { select: {
    number: true, snapshot: true, issuedAt: true, issuedById: true, authorityId: true, recordId: true, v2TemplateId: true,
    delivery: { select: { receivedAt: true, snapshot: true } },
  } },
} satisfies Prisma.SanctionDecisionSelect;

export type DemoDecision = Prisma.SanctionDecisionGetPayload<{ select: typeof demoDecisionSelect }>;

const confirmedFacts = z.object({
  caseNumber: z.string(), occurredAt: z.string(), locationText: z.string(), plateObserved: z.string(),
  vehicleType: z.string(), violationName: z.string(), driverNameMock: z.string().min(1), driverReference: z.string().min(1),
  driverPresentAndCooperating: z.literal(true), preparedAtLocation: z.string().min(1),
  preparerSigned: z.literal(true), driverSigned: z.literal(true), copyDelivered: z.literal(true),
});

export async function demoIssueContext(db: AuthDb, row: StoredCase, decision: DemoDecision, input?: DemoIssueInput) {
  const v2 = getProjectProfile() === "v2";
  if (decision.sourceType !== "SIMULATED" ||
    !(v2 ? await isV2Case(db, row.id) : await matchesDemoCase(db, row))) throw unverifiedDecision();
  const submitted = decision.submitted;
  if (!submitted?.proceedingRecordId || !decision.submittedRevision || decision.currentRevision !== decision.submittedRevision) {
    throw business("Cần nháp đã trình và tham chiếu revision biên bản.");
  }
  const record = await db.procedureDraftConfirmation.findFirst({
    where: { recordId: submitted.proceedingRecordId, draft: { record: { caseId: row.id, kind: "PROCEDURE_DRAFT", sourceType: "SIMULATED" } } },
    select: { recordId: true, revision: true, confirmedAt: true, snapshot: true, draft: { select: {
      record: { select: { referenceMock: true } }, evidence: { select: { evidenceId: true } },
    } } },
  });
  if (!record) throw business("Biên bản tham chiếu chưa được xác nhận mô phỏng.");
  if (record.revision !== submitted.proceedingRevision || (input &&
      (input.proceedingRecordId !== record.recordId || input.proceedingRevision !== record.revision))) {
    throw new IntakeError("CONFLICT_VERSION", "Revision biên bản không khớp bản đã ghim trong nháp quyết định.");
  }
  const confirmed = confirmedFacts.safeParse(record.snapshot);
  const facts = proceedingCaseFacts(row);
  if (!confirmed.success || Object.entries(facts).some(([key, value]) => confirmed.data[key as keyof typeof facts] !== value) ||
      (input && input.driverReference !== confirmed.data.driverReference)) {
    throw business("Người điều khiển hoặc dữ liệu hồ sơ không khớp biên bản đã xác nhận.");
  }
  const basis = v2 ? await v2DecisionBasis(db, row, input) : await verifiedB2Basis(db, row, input);
  const evidenceIds = new Set([...record.draft.evidence, ...submitted.evidence].map(({ evidenceId }) => evidenceId));
  const evidence = await intactCaseEvidence(db, row, [...evidenceIds]);
  if (!record.draft.evidence.length || !evidence) throw business("Cần chứng cứ toàn vẹn của biên bản và quyết định.");

  return {
    ...facts,
    number: v2 ? `QD-HN-${row.caseNumber}` : `DEMO-QD-${row.caseNumber}`,
    driverNameMock: confirmed.data.driverNameMock, driverReference: confirmed.data.driverReference,
    proceeding: { id: record.recordId, revision: record.revision, reference: record.draft.record.referenceMock,
      confirmedAt: record.confirmedAt.toISOString(), location: confirmed.data.preparedAtLocation },
    basis, fineAmount: (basis.minFine + basis.maxFine) / 2, evidence,
    submittedRevision: decision.submittedRevision, content: submitted.content,
    instructions: `Đối chiếu số quyết định và số tiền khi ghi nhận chấp hành nộp phạt. Thời hạn chấp hành là ${basis.complianceDays} ngày kể từ ngày nhận quyết định.`,
  };
}

async function verifiedB2Basis(db: AuthDb, row: StoredCase, input?: DemoIssueInput) {
  const rule = await db.penaltyRule.findFirst({
    where: { orgUnitId: row.orgUnitId, archivedAt: null,
      ...(input && { id: input.penaltyRuleId, currentRevision: input.penaltyRuleRevision }),
      current: { demoVerification: { caseId: row.id }, OR: [{ review: null }, { review: { outcome: "REVIEWED_INTERNAL" } }] },
    },
    orderBy: { id: "asc" },
    select: { id: true, currentRevision: true, current: { select: { demoVerification: true, title: true } } },
  });
  const verification = rule?.current.demoVerification;
  if (!rule || !verification) throw missingDemoBasis();
  return { ...checkedBasis(verification.basis, rule.current.title), ruleId: rule.id, revision: rule.currentRevision,
    title: rule.current.title, reviewerId: verification.reviewerId, acceptedAt: verification.verifiedAt.toISOString() };
}

export type DemoIssueContext = Awaited<ReturnType<typeof demoIssueContext>>;
export type DemoIssuedSnapshot = DemoIssueContext & { issuerName: string; orgUnitName: string; watermark: string };
export type DemoDeliverySnapshot = {
  deliveredBy: string; driverNameMock: string; driverReference: string; location: string;
  receiptConfirmed: true; notes: string | null; dueAt: string;
};
