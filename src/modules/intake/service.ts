import { createHash, randomUUID } from "node:crypto";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { lockWriteIdentity } from "../auth/write-identity";
import { canReopenLinkedEvent, eventCaseLink } from "../cases/event-link";
import { normalizeLocation, normalizePlate, type EventFilters, type EventInput } from "./contract";
import { readEvidence, removeEvidence, validateEvidence, writeEvidence } from "./evidence-storage";
import { IntakeError } from "./errors";
import {
  assertAnyRole, changeEvent, duplicateWarnings, eventReaders, eventSummary, evidenceSummary,
  intakeRoles, listEvents, missing, orgScope, recordEventAudit, refused, reopenRoles, requireEvent, requireStatus, requireVersion,
  roleInUnit, verificationRoles, type IntakeActor,
} from "./repository";

function eventFields(input: EventInput) {
  const { metadata, ...event } = input;
  return {
    ...event, sourceEventKey: event.sourceEventKey ?? null,
    plateNormalized: normalizePlate(event.plateObserved), locationKey: normalizeLocation(event.locationText),
    missingEvidenceReason: metadata?.missingEvidenceReason ?? null,
  };
}

function knownUnique(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export function createIntakeService(db: AuthDb, atomic: RunAuthTransaction) {
  async function catalog(actor: IntakeActor) {
    assertAnyRole(actor, eventReaders);
    const sources = await db.cameraSource.findMany({
      where: { active: true, sourceType: "SIMULATED", orgUnit: orgScope(actor, eventReaders) },
      select: { id: true, code: true, label: true, locationMock: true, orgUnitId: true }, orderBy: { code: "asc" },
    });
    const types = await db.violationType.findMany({
      where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" },
    });
    return {
      sources: sources.map(({ orgUnitId, ...source }) => ({ ...source, canCreate: Boolean(roleInUnit(actor, orgUnitId, intakeRoles)) })),
      types, canCreate: sources.some(({ orgUnitId }) => roleInUnit(actor, orgUnitId, intakeRoles)),
      canVerify: actor.user.roleAssignments.some(({ roleCode }) => roleCode === "VERIFIER"),
    };
  }

  const list = (actor: IntakeActor, filters: EventFilters) => listEvents(db, actor, filters);

  async function detail(actor: IntakeActor, id: string) {
    const event = await requireEvent(db, actor, id, eventReaders);
    const data = await db.cameraEvent.findFirst({
      where: { id, orgUnit: orgScope(actor, eventReaders) },
      select: { ...eventSummary, missingEvidenceReason: true, duplicateOfEventId: true,
        evidence: { orderBy: { revision: "desc" }, select: evidenceSummary },
        verifications: { orderBy: { revision: "desc" }, select: {
          id: true, revision: true, result: true, reason: true, duplicateResolutionReason: true, createdAt: true,
          reviewer: { select: { displayNameMock: true } }, violationType: { select: { name: true } },
        } },
      },
    });
    if (!data) throw missing();
    const intake = Boolean(roleInUnit(actor, event.orgUnitId, intakeRoles));
    const verifier = Boolean(roleInUnit(actor, event.orgUnitId, verificationRoles));
    const { linkedCase, exists, v2ReadOnly, readOnlyOwnerName } = await eventCaseLink(db, actor, id);
    const canReopen = Boolean(roleInUnit(actor, event.orgUnitId, reopenRoles)) && event.status === "VERIFIED";
    return {
      ...data, linkedCase, v2ReadOnly, readOnlyOwnerName, warnings: await duplicateWarnings(db, actor, event),
      allowed: {
        edit: !v2ReadOnly && intake && ["RECEIVED", "NEEDS_CORRECTION"].includes(event.status),
        upload: !v2ReadOnly && intake && ["RECEIVED", "NEEDS_CORRECTION"].includes(event.status),
        flag: !v2ReadOnly && (intake || verifier) && event.status === "RECEIVED",
        start: !v2ReadOnly && verifier && ["RECEIVED", "REOPENED_FOR_VERIFICATION"].includes(event.status),
        submit: !v2ReadOnly && verifier && event.status === "VERIFYING",
        reopen: !v2ReadOnly && canReopen && await canReopenLinkedEvent(db, id, actor),
        createCase: !v2ReadOnly && Boolean(roleInUnit(actor, event.orgUnitId, ["PROCESSOR"])) && event.status === "VERIFIED" && !exists,
      },
    };
  }

  async function create(actor: IntakeActor, input: EventInput, key: string, requestId: string) {
    assertAnyRole(actor, intakeRoles);
    const fields = eventFields(input);
    const requestHash = createHash("sha256").update(JSON.stringify(fields)).digest("hex");
    async function replay(tx: AuthDb) {
      const row = await tx.cameraEvent.findFirst({ where: {
        createdById: actor.user.id, idempotencyKey: key, orgUnit: orgScope(actor, intakeRoles),
      } });
      if (!row) return null;
      if (row.requestHash !== requestHash) throw new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
      return { event: row, replayed: true };
    }
    let outcome;
    try {
      outcome = await atomic(async (tx) => {
        await lockWriteIdentity(tx, actor.id, actor.user.id);
        const previous = await replay(tx);
        if (previous) return previous;
        const source = await tx.cameraSource.findFirst({ where: {
          id: fields.cameraSourceId, active: true, sourceType: "SIMULATED", orgUnit: orgScope(actor, intakeRoles),
        }, select: { id: true, orgUnitId: true } });
        if (!source) throw missing();
        if (!fields.missingEvidenceReason) throw new IntakeError("BUSINESS_RULE_VIOLATION", "Ghi rõ lý do khi chưa tải chứng cứ.");
        if (fields.sourceEventKey && await tx.cameraEvent.findFirst({
          where: { cameraSourceId: source.id, sourceEventKey: fields.sourceEventKey }, select: { id: true },
        })) {
          // Another request may have committed the same key after our first read.
          const concurrentReplay = await replay(tx);
          if (concurrentReplay) return concurrentReplay;
          throw new IntakeError("DUPLICATE_EVENT", "Mã sự kiện đã tồn tại tại nguồn này.");
        }
        const event = await tx.cameraEvent.create({ data: {
          ...fields, orgUnitId: source.orgUnitId, createdById: actor.user.id, idempotencyKey: key, requestHash,
        } });
        await recordEventAudit(tx, { actor, role: "INTAKE", eventId: event.id, unitId: event.orgUnitId,
          action: "CAMERA_EVENT_CREATED", requestId, newStatus: event.status, newVersion: event.version });
        return { event, replayed: false };
      });
    } catch (error) {
      if (!knownUnique(error)) throw error;
      outcome = await replay(db);
      if (!outcome) throw new IntakeError("DUPLICATE_EVENT", "Mã sự kiện đã tồn tại tại nguồn này.");
    }
    const { event, replayed } = outcome;
    const warnings = await duplicateWarnings(db, actor, event);
    return { id: event.id, status: event.status, version: event.version, warnings, replayed };
  }

  async function edit(actor: IntakeActor, id: string, expected: number, changes: EventInput | undefined, requestId: string) {
    try {
      return await atomic(async (tx) => {
        const event = await requireEvent(tx, actor, id, intakeRoles);
        requireVersion(event, expected);
        requireStatus(event, ["RECEIVED", "NEEDS_CORRECTION"]);
        const fields = changes ? eventFields(changes) : undefined;
        if (fields && !await tx.cameraSource.findFirst({
          where: { id: fields.cameraSourceId, orgUnitId: event.orgUnitId, active: true, orgUnit: orgScope(actor, intakeRoles) },
          select: { id: true },
        })) throw missing();
        const latestImage = await tx.evidenceFile.findFirst({
          where: { eventId: id }, orderBy: { revision: "desc" }, select: { revision: true },
        });
        if (!latestImage && !(fields ? fields.missingEvidenceReason : event.missingEvidenceReason)) {
          throw new IntakeError("BUSINESS_RULE_VIOLATION", "Ghi rõ lý do khi chưa có chứng cứ.");
        }
        const changed = fields && Object.entries(fields).some(([key, value]) => {
          const current = event[key as keyof typeof fields];
          return value instanceof Date && current instanceof Date ? value.getTime() !== current.getTime() : value !== current;
        });
        const correcting = event.status === "NEEDS_CORRECTION";
        if (correcting) {
          const review = await tx.verification.findFirst({
            where: { eventId: id }, orderBy: { revision: "desc" }, select: { evidenceRevision: true },
          });
          if (!changed && (latestImage?.revision ?? 0) <= (review?.evidenceRevision ?? 0)) {
            throw new IntakeError("BUSINESS_RULE_VIOLATION", "Hãy cập nhật thông tin hoặc thêm chứng cứ trước khi gửi lại.");
          }
        } else if (!changed) {
          throw new IntakeError("BUSINESS_RULE_VIOLATION", "Chưa có thông tin thay đổi.");
        }
        return changeEvent(tx, actor, event, { ...fields, ...(correcting ? { intakeRevision: { increment: 1 } } : {}) }, {
          role: "INTAKE", action: correcting ? "CAMERA_EVENT_RESUBMITTED" : "CAMERA_EVENT_EDITED", requestId, status: "RECEIVED",
        });
      });
    } catch (error) {
      if (knownUnique(error)) throw new IntakeError("DUPLICATE_EVENT", "Mã sự kiện đã tồn tại tại nguồn này.");
      throw error;
    }
  }

  async function upload(actor: IntakeActor, id: string, expected: number, capturedAt: Date, file: File, requestId: string) {
    const candidate = await requireEvent(db, actor, id, intakeRoles);
    requireVersion(candidate, expected);
    requireStatus(candidate, ["RECEIVED", "NEEDS_CORRECTION"]);
    const image = await validateEvidence(file);
    const evidenceId = randomUUID();
    const storageKey = await writeEvidence(image);
    try {
      return await atomic(async (tx) => {
        const event = await requireEvent(tx, actor, id, intakeRoles);
        requireVersion(event, expected);
        requireStatus(event, ["RECEIVED", "NEEDS_CORRECTION"]);
        const changed = await changeEvent(tx, actor, event, {}, {
          role: "INTAKE", action: "EVIDENCE_ADDED", requestId, evidenceId,
        });
        const latest = await tx.evidenceFile.findFirst({ where: { eventId: id }, select: { revision: true }, orderBy: { revision: "desc" } });
        const evidence = await tx.evidenceFile.create({
          data: { id: evidenceId, eventId: id, uploadedById: actor.user.id, storageKey, capturedAt,
            revision: (latest?.revision ?? 0) + 1, mime: image.mime, sha256: image.sha256, sizeBytes: image.sizeBytes },
          select: evidenceSummary,
        });
        return { evidence, version: changed.version };
      });
    } catch (error) {
      try {
        // If commit outcome is uncertain, preserve bytes for any committed row.
        const persisted = await db.evidenceFile.findUnique({ where: { id: evidenceId }, select: { id: true } });
        if (!persisted) await removeEvidence(storageKey);
      } catch {
        console.error("Evidence cleanup requires reconciliation", { requestId, evidenceId });
      }
      throw error;
    }
  }

  async function download(actor: IntakeActor, id: string, requestId: string) {
    assertAnyRole(actor, eventReaders);
    const row = await db.evidenceFile.findFirst({
      where: { id, event: { orgUnit: orgScope(actor, eventReaders) } },
      select: { storageKey: true, sizeBytes: true, sha256: true, mime: true, event: { select: { id: true, orgUnitId: true } } },
    });
    if (!row || (row.mime !== "image/png" && row.mime !== "image/jpeg")) throw missing();
    const role = roleInUnit(actor, row.event.orgUnitId, eventReaders);
    if (!role) throw refused();
    const bytes = await readEvidence(row);
    await recordEventAudit(db, { actor, role, eventId: row.event.id, unitId: row.event.orgUnitId,
      action: "EVIDENCE_ACCESSED", requestId, evidenceId: id });
    return { bytes, mime: row.mime };
  }

  return { catalog, create, detail, download, edit, list, upload };
}
