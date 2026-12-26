import { createHash } from "node:crypto";
import type { AuthDb } from "../auth/repository";
import { business, type StoredCase } from "../cases/policy";
import { editionPolicyVersion, editionPurpose, editionSchemaVersion, editionSnapshot, type EditionSnapshot } from "./edition-contract";

// A server-side fixture tool must bind a generated event ID to an entry in this catalog.
// Intake labels, the observed plate, location text and sourceEventKey never select an entry.
const fixtureCatalogVersion = 1;
const fixtures = {
  SIGNAL_CAR: {
    vehicleType: "CAR",
    demoPlate: "DEMO-840201",
    occurredAt: "2026-11-20T02:00:00.000Z",
    demoArea: "DEMO_AREA_A",
    violationTypeCode: "SIM_SIGNAL",
    behaviorGroup: "SIGNAL",
  },
  LANE_CAR: {
    vehicleType: "CAR",
    demoPlate: "DEMO-840201",
    occurredAt: "2026-11-20T02:00:00.000Z",
    demoArea: "DEMO_AREA_B",
    violationTypeCode: "SIM_LANE",
    behaviorGroup: "LANE",
  },
} as const satisfies Record<string, Omit<EditionSnapshot, "violationDate" | "demoStatus"> & {
  occurredAt: string; violationTypeCode: string;
}>;

const vietnamDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
});
const badSource = () => business("Cần nguồn thông báo mô phỏng và fixture đã đăng ký, khớp hồ sơ và phiên bản xác minh.");

export function digestJson(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}

export function previewDigest(editionId: string, contentVersion: number, payload: EditionSnapshot) {
  const { vehicleType, demoPlate, violationDate, demoArea, behaviorGroup, demoStatus } = editionSnapshot.parse(payload);
  const canonical = { editionId, contentVersion, schemaVersion: editionSchemaVersion, policyVersion: editionPolicyVersion,
    payload: { vehicleType, demoPlate, violationDate, demoArea, behaviorGroup, demoStatus } };
  return digestJson(canonical);
}

// Called under the Case and event locks used by the existing Case/Notice/Verification writers.
export async function loadEditionSource(db: AuthDb, row: StoredCase, now: Date) {
  const binding = await db.publicationFixtureBinding.findUnique({
    where: { eventId: row.eventId },
    select: {
      catalogVersion: true, fixtureCode: true,
      event: { select: {
        status: true, sourceType: true, vehicleTypeObserved: true, occurredAt: true,
        verifications: { orderBy: { revision: "desc" }, take: 1, select: {
          id: true, revision: true, result: true, violationTypeId: true, violationType: { select: { code: true } },
        } },
      } },
    },
  });
  if (!binding || binding.catalogVersion !== fixtureCatalogVersion || !Object.hasOwn(fixtures, binding.fixtureCode)) throw badSource();
  const fixture = fixtures[binding.fixtureCode as keyof typeof fixtures];
  const event = binding.event;
  const verification = event.verifications[0];
  if (row.sourceType !== "SIMULATED" || event.sourceType !== "SIMULATED" || event.status !== "VERIFIED" ||
      row.vehicleTypeObserved !== fixture.vehicleType || event.vehicleTypeObserved !== fixture.vehicleType ||
      row.occurredAt.toISOString() !== fixture.occurredAt || event.occurredAt.toISOString() !== fixture.occurredAt ||
      verification?.result !== "VERIFIED" || verification.revision !== row.verificationRevision ||
      verification.violationTypeId !== row.violationTypeId || verification.violationType?.code !== fixture.violationTypeCode) {
    throw badSource();
  }

  const approval = await db.auditLog.findFirst({
    where: { entityType: "ViolationCase", entityId: row.id, action: "APPROVE_CASE", effectiveRoleCode: "APPROVER",
      afterJson: { path: ["verificationRevision"], equals: row.verificationRevision } },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  const attempt = await db.deliveryAttempt.findFirst({
    where: { status: "SUCCESS", notice: { caseId: row.id, status: "ISSUED", sourceType: "SIMULATED" } },
    orderBy: [{ resultAt: "desc" }, { id: "desc" }],
    select: { id: true, attemptedAt: true, resultAt: true, notice: { select: { id: true, issuedAt: true, approvedById: true } } },
  });
  const issuedAt = attempt?.notice.issuedAt;
  if (!approval || !attempt?.notice.approvedById || !issuedAt ||
      issuedAt > attempt.attemptedAt || attempt.attemptedAt > attempt.resultAt || attempt.resultAt > now) throw badSource();

  const payload = editionSnapshot.parse({
    vehicleType: fixture.vehicleType,
    demoPlate: fixture.demoPlate,
    violationDate: vietnamDate.format(row.occurredAt),
    demoArea: fixture.demoArea,
    behaviorGroup: fixture.behaviorGroup,
    demoStatus: "NOTICE_RECORDED",
  });
  const sources = {
    sourceRevision: row.verificationRevision, fixtureEventId: row.eventId, verificationId: verification.id,
    caseApprovalId: approval.id, deliveryAttemptId: attempt.id,
  };
  return { ...sources, payload, sourceFingerprint: digestJson({
    purpose: editionPurpose, caseId: row.id, ...sources, catalogVersion: binding.catalogVersion, fixtureCode: binding.fixtureCode,
    noticeId: attempt.notice.id, approvedById: attempt.notice.approvedById, issuedAt, attemptedAt: attempt.attemptedAt,
    resultAt: attempt.resultAt, payload,
  }) };
}
