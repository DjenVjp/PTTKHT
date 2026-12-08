import type { VerificationResult } from "../../../.local/prisma-client/enums";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { canReopenLinkedEvent, isColleagueLockedV2Event } from "../cases/event-link";
import { awaitingVerificationStatuses, type ReviewInput } from "../intake/contract";
import { readEvidence } from "../intake/evidence-storage";
import { IntakeError } from "../intake/errors";
import {
  changeEvent, duplicateRoles, duplicateWarnings, eventReaders, reopenRoles, requireEvent,
  requireStatus, requireVersion, refused, roleInUnit, verificationRoles, type IntakeActor, type StoredEvent,
} from "../intake/repository";
import { lockCaseSource } from "./case-source";

async function addRevision(tx: AuthDb, event: StoredEvent, actor: IntakeActor, input: {
  result: VerificationResult; reason: string; evidenceRevision: number;
  violationTypeId?: string; duplicateResolutionReason?: string;
}) {
  const previous = await tx.verification.findFirst({
    where: { eventId: event.id }, orderBy: { revision: "desc" }, select: { revision: true },
  });
  const row = await tx.verification.create({ data: {
    ...input, eventId: event.id, reviewerId: actor.user.id, revision: (previous?.revision ?? 0) + 1,
  }, select: { revision: true } });
  return row.revision;
}

async function checkedOriginal(tx: AuthDb, actor: IntakeActor, event: StoredEvent, originalId: string) {
  if (originalId === event.id) throw new IntakeError("INVALID_INPUT", "Không thể chọn chính bản ghi đang xem.");
  const original = await requireEvent(tx, actor, originalId, eventReaders);
  if (original.orgUnitId !== event.orgUnitId) throw new IntakeError("NOT_FOUND", "Không tìm thấy bản ghi gốc trong phạm vi được phép.");
  // Lock in stable order before inspecting chains, so opposite links cannot win concurrently.
  await tx.$queryRaw`SELECT id FROM public.camera_events
    WHERE org_unit_id = ${event.orgUnitId}::uuid AND id IN (${event.id}::uuid, ${original.id}::uuid)
    ORDER BY id FOR UPDATE`;
  const locked = await requireEvent(tx, actor, original.id, eventReaders);
  if (locked.status === "DUPLICATE" || await tx.cameraEvent.findFirst({
    where: { orgUnitId: event.orgUnitId, duplicateOfEventId: event.id }, select: { id: true },
  })) throw new IntakeError("BUSINESS_RULE_VIOLATION", "Chọn một bản ghi gốc chưa được liên kết như bản sao.");
}

export function createVerificationService(atomic: RunAuthTransaction) {
  function start(actor: IntakeActor, id: string, expected: number, requestId: string) {
    return atomic(async (tx) => {
      const event = await requireEvent(tx, actor, id, verificationRoles);
      if (await isColleagueLockedV2Event(tx, id, actor)) throw refused();
      requireVersion(event, expected);
      requireStatus(event, awaitingVerificationStatuses);
      return changeEvent(tx, actor, event, {}, { role: "VERIFIER", action: "VERIFICATION_STARTED", requestId, status: "VERIFYING" });
    });
  }

  function reopen(actor: IntakeActor, id: string, expected: number, reason: string, requestId: string) {
    return atomic(async (tx) => {
      await requireEvent(tx, actor, id, reopenRoles);
      await lockCaseSource(tx, id);
      const event = await requireEvent(tx, actor, id, reopenRoles);
      if (await isColleagueLockedV2Event(tx, id, actor)) throw refused();
      requireVersion(event, expected);
      requireStatus(event, ["VERIFIED"]);
      if (!await canReopenLinkedEvent(tx, id, actor)) {
        throw new IntakeError("BUSINESS_RULE_VIOLATION", "Chỉ mở lại khi hồ sơ liên kết đã được trả và còn chờ kết luận xác minh mới.");
      }
      return changeEvent(tx, actor, event, {}, {
        role: "APPROVER", action: "VERIFICATION_REOPENED", requestId, reason, status: "REOPENED_FOR_VERIFICATION",
      });
    });
  }

  function flag(actor: IntakeActor, id: string, expected: number, originalId: string, reason: string, requestId: string) {
    return atomic(async (tx) => {
      const event = await requireEvent(tx, actor, id, duplicateRoles);
      const role = roleInUnit(actor, event.orgUnitId, event.status === "VERIFYING" ? verificationRoles : duplicateRoles);
      if (!role) throw refused();
      requireVersion(event, expected);
      requireStatus(event, ["RECEIVED", "VERIFYING"]);
      await checkedOriginal(tx, actor, event, originalId);
      const changed = await changeEvent(tx, actor, event, { duplicateOfEventId: originalId }, {
        role, action: "CAMERA_EVENT_DUPLICATE_CONFIRMED", requestId, reason, duplicateOfEventId: originalId, status: "DUPLICATE",
      });
      const count = await tx.evidenceFile.findFirst({
        where: { eventId: event.id }, orderBy: { revision: "desc" }, select: { revision: true },
      });
      const revision = await addRevision(tx, event, actor, { result: "DUPLICATE", reason, evidenceRevision: count?.revision ?? 0 });
      return { ...changed, revision };
    });
  }

  function submit(actor: IntakeActor, id: string, input: ReviewInput, requestId: string) {
    return atomic(async (tx) => {
      const event = await requireEvent(tx, actor, id, verificationRoles);
      if (await isColleagueLockedV2Event(tx, id, actor)) throw refused();
      requireVersion(event, input.expectedVersion);
      requireStatus(event, ["VERIFYING"]);
      const { result, reason, duplicateOfEventId, duplicateResolutionReason, violationTypeId } = input;
      if ((result === "DUPLICATE") !== Boolean(duplicateOfEventId) || (result !== "VERIFIED" && (duplicateResolutionReason || violationTypeId))) {
        throw new IntakeError("INVALID_INPUT", "Thông tin bổ sung không phù hợp với kết luận.");
      }
      const evidence = await tx.evidenceFile.findMany({ where: { eventId: event.id }, orderBy: { revision: "desc" } });
      let checkedEvidenceId: string | undefined;
      if (result === "VERIFIED") {
        if (!violationTypeId || !await tx.violationType.findFirst({ where: { id: violationTypeId, active: true }, select: { id: true } })) {
          throw new IntakeError("BUSINESS_RULE_VIOLATION", "Chọn một phân loại nghi vấn đang sử dụng.");
        }
        for (const row of evidence) {
          try {
            await readEvidence(row);
            checkedEvidenceId = row.id;
            break;
          } catch (error) {
            if (!(error instanceof IntakeError)) throw error;
          }
        }
        if (!checkedEvidenceId) throw new IntakeError("BUSINESS_RULE_VIOLATION", "Cần ít nhất một ảnh chứng cứ còn nguyên vẹn.");
        if (!duplicateResolutionReason && (await duplicateWarnings(tx, actor, event)).length) {
          throw new IntakeError("BUSINESS_RULE_VIOLATION", "Ghi lý do loại trừ nghi trùng trước khi xác minh.");
        }
      }
      if (duplicateOfEventId) await checkedOriginal(tx, actor, event, duplicateOfEventId);
      const changed = await changeEvent(tx, actor, event, { duplicateOfEventId: duplicateOfEventId ?? null }, {
        role: "VERIFIER", action: "VERIFICATION_SUBMITTED", requestId, status: result,
        reason, evidenceId: checkedEvidenceId, duplicateOfEventId, duplicateResolutionReason,
      });
      const revision = await addRevision(tx, event, actor, {
        result, reason, evidenceRevision: evidence[0]?.revision ?? 0, violationTypeId, duplicateResolutionReason,
      });
      return { ...changed, revision };
    });
  }

  return { start, reopen, flag, submit };
}
