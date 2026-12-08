import type { Prisma } from "../../../.local/prisma-client/client";
import type { ProceedingKind } from "../../../.local/prisma-client/enums";
import type { AuthDb } from "../auth/repository";
import { IntakeError } from "../intake/errors";
import type { ProcedureDraftInput, StartResolutionInput } from "./contract";

const keyReused = () => new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");

export function proceedingReceipt(actorId: string, kind: ProceedingKind, key: string, caseId: string, requestHash: string) {
  const identity = { actorId, kind, key };
  return {
    async replay(db: AuthDb) {
      const receipt = await db.proceedingCommandReceipt.findUnique({
        where: { actorId_kind_key: identity },
        select: { requestHash: true, recordId: true, resultVersion: true, record: { select: { caseId: true } } },
      });
      if (!receipt) return null;
      if (receipt.record.caseId !== caseId || receipt.requestHash !== requestHash) throw keyReused();
      return receipt;
    },
    async save(db: AuthDb, recordId: string, resultVersion: number) {
      const result = await db.proceedingCommandReceipt.createMany({
        data: { ...identity, requestHash, recordId, resultVersion }, skipDuplicates: true,
      });
      if (result.count !== 1) throw keyReused();
    },
  };
}

export function appendProceeding(db: AuthDb, caseId: string, recordedById: string,
  record: { contact: StartResolutionInput["contact"]; deliveryAttemptId: string } |
    Pick<ProcedureDraftInput, "procedureCode" | "referenceMock">,
) {
  const snapshot: Pick<Prisma.ProceedingRecordUncheckedCreateInput, "kind" | "referenceMock" |
    "contactChannel" | "contactOutcome" | "deliveryAttemptId" | "procedureCode"> = "contact" in record ? {
      kind: "CONTACT", referenceMock: record.contact.referenceMock, contactChannel: record.contact.channel,
      contactOutcome: record.contact.outcome, deliveryAttemptId: record.deliveryAttemptId,
    } : { kind: "PROCEDURE_DRAFT", procedureCode: record.procedureCode, referenceMock: record.referenceMock };
  return db.proceedingRecord.create({ data: { ...snapshot, caseId, recordedById, recordedAt: new Date() },
    select: { id: true } });
}
