import type { AuthDb } from "../auth/repository";
import type { StoredCase } from "../cases/policy";

export const publicationSourceBlock = "Cần hồ sơ đã duyệt, nguồn xác minh đúng phiên bản và lần gửi thành công của thông báo thuộc hồ sơ.";

export async function eligiblePublicationSource(db: AuthDb, row: StoredCase) {
  const event = await db.cameraEvent.findUnique({
    where: { id: row.eventId },
    select: { status: true, sourceType: true, vehicleTypeObserved: true },
  });
  const verification = await db.verification.findFirst({
    where: { eventId: row.eventId }, orderBy: { revision: "desc" },
    select: { revision: true, result: true, violationTypeId: true },
  });
  if (row.sourceType !== "SIMULATED" || event?.sourceType !== "SIMULATED" || event.status !== "VERIFIED" ||
      event.vehicleTypeObserved !== row.vehicleTypeObserved || verification?.result !== "VERIFIED" ||
      verification.revision !== row.verificationRevision || verification.violationTypeId !== row.violationTypeId) return false;

  const approval = await db.auditLog.findFirst({
    where: { entityType: "ViolationCase", entityId: row.id, action: "APPROVE_CASE", effectiveRoleCode: "APPROVER",
      afterJson: { path: ["verificationRevision"], equals: row.verificationRevision } },
    select: { id: true },
  });
  if (!approval) return false;
  const contact = await db.proceedingRecord.findFirst({
    where: { caseId: row.id, kind: "CONTACT", sourceType: "SIMULATED" },
    select: { recordedAt: true, deliveryAttempt: { select: {
      status: true, attemptedAt: true, resultAt: true, notice: { select: {
        caseId: true, status: true, issuedAt: true, sourceType: true, approvedById: true,
      } },
    } } },
  });
  const attempt = contact?.deliveryAttempt;
  const notice = attempt?.notice;
  return Boolean(contact && attempt?.status === "SUCCESS" && notice?.caseId === row.id &&
    notice.sourceType === "SIMULATED" && notice.status === "ISSUED" && notice.approvedById && notice.issuedAt &&
    notice.issuedAt <= attempt.attemptedAt && attempt.attemptedAt <= attempt.resultAt &&
    attempt.resultAt <= contact.recordedAt && contact.recordedAt <= new Date());
}
