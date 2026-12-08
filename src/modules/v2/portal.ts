import { z } from "zod";
import type { AuthDb } from "../auth/repository";
import { type CaseStatus, ObservedVehicleType } from "../../../.local/prisma-client/enums";
import {
  formatDisplayPlate,
  inferVietnamPlateColor,
  normalizeVietnamPlate,
  validateVietnamPlate,
  VIETNAM_PLATE_INPUT_REGEX,
} from "../../shared/vietnam-plate";
import { readEvidence } from "../intake/evidence-storage";
import { IntakeError } from "../intake/errors";
import { missing, type IntakeActor } from "../intake/repository";
import { caseEvidenceOptions } from "../proceedings/case-evidence";
import { complianceDecision } from "../proceedings/compliance-context";
import { demoDecisionSelect } from "../proceedings/decision-demo-context";
import { ownedCases, requireCitizen, requireOwnedCase } from "./ownership";
import { v2Connection } from "./scope";

export const citizenCaseFilter = z.strictObject({
  q: z.string().trim().max(60).default(""),
  page: z.string().regex(/^[1-9][0-9]{0,3}$/).transform(Number).optional(),
  history: z.literal("1").optional(),
});

const caseSummary = {
  id: true, caseNumber: true, plateObserved: true, occurredAt: true, violationName: true, status: true,
} as const;

export const citizenLookupInput = z.strictObject({
  vehicleType: z.enum([ObservedVehicleType.CAR, ObservedVehicleType.MOTORCYCLE, ObservedVehicleType.OTHER]),
  plate: z.string().trim().max(24).regex(VIETNAM_PLATE_INPUT_REGEX),
  page: z.int().min(1).max(9999).default(1),
}).superRefine(({ plate, vehicleType }, ctx) => {
  const result = validateVietnamPlate(plate, vehicleType, { allowLegacySimV2: true });
  if (!result.valid) {
    ctx.addIssue({ code: "custom", path: ["plate"], message: result.reason });
  }
}).transform(({ plate, vehicleType, page }) => ({
  vehicleType,
  plate: normalizeVietnamPlate(plate),
  page,
}));

export const publicLookupStatuses = [
  "AWAITING_CONTACT",
  "UNDER_RESOLUTION",
  "AWAITING_COMPLIANCE",
  "CLOSED_COMPLIED",
] as const satisfies readonly CaseStatus[];

const publicStatusLabels: Record<(typeof publicLookupStatuses)[number], string> = {
  AWAITING_CONTACT: "Chưa xử phạt · Chờ liên hệ giải quyết",
  UNDER_RESOLUTION: "Đang giải quyết",
  AWAITING_COMPLIANCE: "Chưa nộp phạt · Chờ chấp hành",
  CLOSED_COMPLIED: "Đã xử phạt · Hoàn tất chấp hành",
};

const lookupFields = {
  plateObserved: true,
  plateNormalized: true,
  vehicleTypeObserved: true,
  occurredAt: true,
  locationText: true,
  violationName: true,
  status: true,
  originUnitName: true,
  event: { select: { orgUnit: { select: { name: true, addressMock: true, contactPhoneMock: true } } } },
  orgUnit: { select: { name: true, addressMock: true, contactPhoneMock: true } },
  notices: {
    where: { status: "ISSUED" as const },
    orderBy: { issuedAt: "desc" as const },
    take: 1,
    select: { noticeNumber: true },
  },
} as const;

export async function lookupCitizenCases(db: AuthDb, input: z.output<typeof citizenLookupInput>) {
  if (!await v2Connection(db)) throw missing();
  const limit = 12;
  const where = {
    sourceType: "SIMULATED" as const,
    orgUnit: { active: true, sourceType: "SIMULATED" as const },
    status: { in: [...publicLookupStatuses] },
    plateNormalized: input.plate,
    vehicleTypeObserved: input.vehicleType,
  };
  const [total, rows] = await Promise.all([
    db.violationCase.count({ where }),
    db.violationCase.findMany({
      where,
      select: lookupFields,
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      skip: (input.page - 1) * limit,
    }),
  ]);
  const data = rows.slice(0, limit).map((row) => ({
    plateObserved: formatDisplayPlate(row.plateObserved, row.vehicleTypeObserved),
    plateColor: inferVietnamPlateColor(row.plateNormalized, row.vehicleTypeObserved),
    vehicleTypeObserved: row.vehicleTypeObserved,
    occurredAt: row.occurredAt,
    locationText: row.locationText,
    violationName: row.violationName,
    status: row.status,
    statusLabel: publicStatusLabels[row.status as (typeof publicLookupStatuses)[number]] ?? "Đang xử lý",
    noticeNumber: row.notices[0]?.noticeNumber ?? null,
    detectingUnit: {
      name: row.originUnitName,
      addressMock: row.event.orgUnit.addressMock,
      contactPhoneMock: row.event.orgUnit.contactPhoneMock,
    },
    resolvingUnit: {
      name: row.orgUnit.name,
      addressMock: row.orgUnit.addressMock,
      contactPhoneMock: row.orgUnit.contactPhoneMock,
    },
  }));
  return {
    data,
    total,
    plate: input.plate,
    vehicleType: input.vehicleType,
    queriedAt: new Date().toISOString(),
    page: input.page,
    hasMore: input.page < 9999 && rows.length > limit,
  };
}

export async function citizenOverview(db: AuthDb, actor: IntakeActor) {
  const citizen = await requireCitizen(db, actor);
  const counts = await db.violationCase.groupBy({ by: ["status"], where: ownedCases(actor), _count: { _all: true } });
  const total = counts.reduce((sum, row) => sum + row._count._all, 0);
  const awaitingCompliance = counts.find(({ status }) => status === "AWAITING_COMPLIANCE")?._count._all ?? 0;
  const closed = counts.find(({ status }) => status === "CLOSED_COMPLIED")?._count._all ?? 0;
  return { reference: citizen.reference, displayName: citizen.displayNameMock, total, awaitingCompliance, closed };
}

export async function listCitizenCases(db: AuthDb, actor: IntakeActor, query: z.infer<typeof citizenCaseFilter>) {
  await requireCitizen(db, actor);
  const { q, page = 1, history } = query;
  const limit = 12;
  const paymentOwner = { recordedById: actor.user.id };
  const issuedWithPayment = {
    sourceType: "SIMULATED", status: "ISSUED",
    demoIssuance: { v2TemplateId: { not: null }, delivery: { complianceRecords: { some: paymentOwner } } },
  } as const;
  const rows = await db.violationCase.findMany({
    where: { ...ownedCases(actor), ...(history && { sanctionDecisions: { some: issuedWithPayment } }),
      ...(q && { caseNumber: { contains: q, mode: "insensitive" } }) },
    select: { ...caseSummary, sanctionDecisions: {
      where: issuedWithPayment, take: 1, select: { demoIssuance: { select: { delivery: { select: {
        complianceRecords: { where: paymentOwner, take: 1, orderBy: { revision: "desc" },
          select: { paidAt: true, review: { select: { outcome: true } } } },
      } } } } },
    } },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: limit + 1, skip: (page - 1) * limit,
  });
  const data = rows.slice(0, limit).map(({ sanctionDecisions, ...row }) => {
    const payment = sanctionDecisions[0]?.demoIssuance?.delivery?.complianceRecords[0];
    return { ...row, payment: payment ? { paidAt: payment.paidAt, status: payment.review?.outcome ?? "RECORDED" as const } : null };
  });
  return { data, page, hasMore: rows.length > limit && page < 9999 };
}

const decisionSummary = z.object({
  issuerName: z.string(),
  orgUnitName: z.string(),
  content: z.string(),
  basis: z.object({ documentCode: z.string(), citation: z.string() }),
});

async function sharedEvidence(db: AuthDb, row: Awaited<ReturnType<typeof requireOwnedCase>>["row"], recordId: string) {
  const confirmation = await db.procedureDraftConfirmation.findFirst({
    where: { recordId, draft: { record: { caseId: row.id, sourceType: "SIMULATED", kind: "PROCEDURE_DRAFT" } } },
    select: { confirmedAt: true, draft: { select: { evidence: { select: { evidenceId: true } } } } },
  });
  const ids = new Set(confirmation?.draft.evidence.map(({ evidenceId }) => evidenceId));
  return { evidence: (await caseEvidenceOptions(db, row)).filter(({ id }) => ids.has(id)), confirmedAt: confirmation?.confirmedAt ?? null };
}

export async function citizenCase(db: AuthDb, actor: IntakeActor, caseId: string) {
  const citizen = await requireCitizen(db, actor);
  const { row, link } = await requireOwnedCase(db, actor, caseId);
  const [unit, { evidence, confirmedAt }, issued] = await Promise.all([
    db.orgUnit.findUniqueOrThrow({ where: { id: row.orgUnitId }, select: { name: true, addressMock: true } }),
    sharedEvidence(db, row, link.recordId),
    db.sanctionDecision.findFirst({
      where: { caseId, sourceType: "SIMULATED", status: "ISSUED",
        demoIssuance: { v2TemplateId: { not: null }, recordId: link.recordId, delivery: { isNot: null } } },
      select: demoDecisionSelect,
    }),
  ]);
  let decision = null;
  if (issued?.demoIssuance) {
    try {
      const facts = complianceDecision(row, issued);
      if (facts.driverReference === citizen.reference && facts.driverNameMock === citizen.displayNameMock) {
        const summary = decisionSummary.safeParse(issued.demoIssuance.snapshot);
        decision = { version: issued.version, number: facts.number, fineAmount: facts.fineAmount,
          receivedAt: facts.receivedAt, dueAt: facts.dueAt, issuedAt: issued.demoIssuance.issuedAt,
          summary: summary.success ? summary.data : null };
      }
    } catch (error) {
      if (!(error instanceof IntakeError)) throw error;
    }
  }

  const payment = decision && issued ? await db.complianceRecord.findFirst({
    where: { decisionId: issued.id, recordedById: actor.user.id }, orderBy: { revision: "desc" },
    select: { receiptCode: true, paidAmount: true, paidAt: true, review: { select: { outcome: true, reviewedAt: true } } },
  }) : null;
  await requireOwnedCase(db, actor, caseId);
  const paymentBlock = !decision ? "Chưa có quyết định đã giao." :
    payment ? "Hồ sơ đã ghi nhận giao dịch nộp phạt." :
    row.status !== "AWAITING_COMPLIANCE" ? "Hồ sơ chưa ở trạng thái chờ chấp hành." :
    new Date() > decision.dueAt ? "Đã hết thời gian nộp phạt mô phỏng." : null;
  return {
    id: row.id, caseNumber: row.caseNumber, plateObserved: row.plateObserved, occurredAt: row.occurredAt,
    location: row.locationText, vehicleType: row.vehicleTypeObserved, unit,
    violationName: row.violationName, status: row.status, version: row.version,
    linkedAt: link.linkedAt, confirmedAt, closedAt: row.closedAt, evidence, decision, payment, paymentBlock,
  };
}

export async function citizenEvidence(db: AuthDb, actor: IntakeActor, caseId: string, evidenceId: string, requestId: string) {
  await requireCitizen(db, actor);
  const { row, link } = await requireOwnedCase(db, actor, caseId);
  if (!(await sharedEvidence(db, row, link.recordId)).evidence.some(({ id }) => id === evidenceId)) throw missing();
  const file = await db.evidenceFile.findFirst({
    where: { id: evidenceId, eventId: row.eventId, event: { orgUnitId: row.orgUnitId, sourceType: "SIMULATED" } },
    select: { storageKey: true, sizeBytes: true, sha256: true, mime: true },
  });
  if (!file || (file.mime !== "image/jpeg" && file.mime !== "image/png")) throw missing();
  const bytes = await readEvidence(file);
  await requireOwnedCase(db, actor, caseId);
  await db.auditLog.create({ data: { actorUserId: actor.user.id, orgUnitId: row.orgUnitId, action: "READ_V2_CITIZEN_EVIDENCE",
    entityType: "ViolationCase", entityId: caseId, requestId, afterJson: { evidenceId } } });
  return { bytes, mime: file.mime };
}
