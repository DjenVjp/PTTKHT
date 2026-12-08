import type { AuthDb } from "../auth/repository";
import type { StoredCase } from "../cases/policy";
import { successfulDelivery } from "../notifications/activity";
import type { ConfirmInternalDraftInput } from "./contract";

export const confirmedDraftBlock = "Biên bản đã xác nhận mô phỏng và chỉ có thể xem.";
export const confirmationEvidenceRequired = "Cần ít nhất một chứng cứ còn nguyên vẹn đã lưu trong phiên bản biên bản này.";

export async function confirmationContact(db: AuthDb, caseId: string) {
  const deliveryAttemptId = await successfulDelivery(db, caseId);
  return deliveryAttemptId && db.proceedingRecord.findFirst({
    where: { caseId, kind: "CONTACT", deliveryAttemptId },
    select: { id: true, recordedAt: true },
  });
}

export function proceedingCaseFacts(row: StoredCase) {
  return {
    caseNumber: row.caseNumber,
    occurredAt: row.occurredAt.toISOString(),
    locationText: row.locationText,
    plateObserved: row.plateObserved,
    vehicleType: row.vehicleTypeObserved,
    violationName: row.violationName,
  };
}

export function confirmationSnapshot(row: StoredCase, input: ConfirmInternalDraftInput, preparerNameMock: string) {
  return {
    ...proceedingCaseFacts(row),
    preparerNameMock,
    driverNameMock: input.driverNameMock,
    driverReference: input.driverReference,
    driverIdentification: input.driverIdentification,
    driverPresentAndCooperating: input.driverPresentAndCooperating,
    preparedAtLocation: input.preparedAtLocation,
    preparationReason: input.preparationReason,
    driverStatement: input.driverStatement,
    preparerSigned: input.preparerSigned,
    driverSigned: input.driverSigned,
    copyDelivered: input.copyDelivered,
  };
}
