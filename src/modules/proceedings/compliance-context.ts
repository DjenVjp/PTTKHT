import { z } from "zod";
import type { AuthDb } from "../auth/repository";
import { assigned, business, isEligiblePerson, type StoredCase } from "../cases/policy";
import type { IntakeActor } from "../intake/repository";
import { demoBasis } from "../legal/demo-basis";
import { getProjectProfile } from "../../shared/project-profile";
import { isV2Case } from "../v2/scope";
import { demoQaEnabled, matchesDemoCase } from "../legal/demo-basis";
import type { DemoDecision } from "./decision-demo-context";

const issuedFacts = z.object({
  number: z.string().min(1), caseNumber: z.string().min(1),
  fineAmount: z.int().positive(), driverNameMock: z.string().min(1), driverReference: z.string().min(1),
  basis: z.object({ profile: z.literal(demoBasis.profile), status: z.literal(demoBasis.status),
    obligation: z.literal("FINE_ONLY"), complianceDays: z.literal(demoBasis.complianceDays) }),
});
const deliveredFacts = z.object({
  receiptConfirmed: z.literal(true), driverNameMock: z.string(), driverReference: z.string(), dueAt: z.iso.datetime(),
});

export async function complianceEnabled(db: AuthDb, row: StoredCase, staffId?: string) {
  return getProjectProfile() === "v2" ? isV2Case(db, row.id, staffId)
    : await demoQaEnabled(db) && await matchesDemoCase(db, row);
}

export function complianceDecision(row: Pick<StoredCase, "caseNumber">, decision: DemoDecision) {
  const issued = decision.demoIssuance;
  if (decision.status !== "ISSUED" || decision.sourceType !== "SIMULATED" || !issued) {
    throw business("Cần quyết định mô phỏng B2 đã ban hành cho hồ sơ.");
  }
  if (!issued.delivery) throw business("Cần ghi nhận giao trực tiếp quyết định trước khi ghi chấp hành.");
  const facts = issuedFacts.safeParse(issued.snapshot);
  const received = deliveredFacts.safeParse(issued.delivery.snapshot);
  const receivedAt = issued.delivery.receivedAt;
  if (!facts.success || !received.success || receivedAt < issued.issuedAt || facts.data.number !== issued.number ||
      facts.data.caseNumber !== row.caseNumber || facts.data.driverNameMock !== received.data.driverNameMock ||
      facts.data.driverReference !== received.data.driverReference ||
      Date.parse(received.data.dueAt) !== receivedAt.getTime() + facts.data.basis.complianceDays * 86_400_000) {
    throw business("Dữ liệu ban hành hoặc giao nhận không khớp tình huống mô phỏng B2.");
  }
  return { number: issued.number, fineAmount: facts.data.fineAmount,
    driverNameMock: facts.data.driverNameMock, driverReference: facts.data.driverReference,
    receivedAt, dueAt: new Date(received.data.dueAt) };
}

export function checkPayment(details: ReturnType<typeof complianceDecision>, payment: { paidAmount: number; paidAt: Date }, now: Date) {
  if (payment.paidAmount !== details.fineAmount) throw business("Số tiền trên chứng từ phải bằng toàn bộ mức phạt mô phỏng.");
  if (payment.paidAt < details.receivedAt || payment.paidAt > details.dueAt || payment.paidAt > now) {
    throw business("Thời điểm nộp phải từ lúc nhận quyết định đến hạn mô phỏng và không ở tương lai.");
  }
}

export async function complianceAssignee(db: AuthDb, actor: IntakeActor, row: StoredCase,
  duty: "PROCESSOR" | "APPROVER", readClosed = false) {
  const holdsDuty = readClosed && row.status === "CLOSED_COMPLIED" && row.closedAt ?
    Boolean(await db.caseAssignment.findFirst({ where: { caseId: row.id, duty,
      assignedToId: actor.user.id, endedAt: row.closedAt }, select: { id: true } })) :
    assigned(row, duty) === actor.user.id;
  return holdsDuty && await isEligiblePerson(db, row.orgUnitId, duty, actor.user.id);
}

export const publishedComplianceBlock = "Hồ sơ có bản công khai nội bộ đang phát hành. B3 chưa có chính sách xử lý khi đóng.";
export async function hasPublishedEdition(db: AuthDb, caseId: string) {
  return Boolean(await db.publicationEdition.findFirst({ where: { caseId, status: "PUBLISHED" }, select: { id: true } }));
}
