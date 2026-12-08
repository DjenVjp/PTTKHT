import type { Prisma } from "../../../.local/prisma-client/client";
import type { CameraEventStatus, RoleCode } from "../../../.local/prisma-client/enums";
import type { AuthDb } from "../auth/repository";
import { lockWriteIdentity } from "../auth/write-identity";
import { vietnamDateRange } from "../../shared/vietnam-date-range";
import { awaitingVerificationStatuses, normalizePlate, type EventFilters } from "./contract";
import { IntakeError } from "./errors";

export type IntakeActor = {
  id: string;
  user: { id: string; orgUnit: { id: string }; roleAssignments: { roleCode: RoleCode; orgUnitId: string }[] };
};
export const eventReaders: RoleCode[] = ["INTAKE", "VERIFIER", "PROCESSOR", "APPROVER"];
export const intakeRoles: RoleCode[] = ["INTAKE"];
export const verificationRoles: RoleCode[] = ["VERIFIER"];
export const duplicateRoles: RoleCode[] = ["INTAKE", "VERIFIER"];
export const reopenRoles: RoleCode[] = ["APPROVER"];

export function roleInUnit(actor: IntakeActor, unitId: string, roles: RoleCode[]) {
  return roles.find((role) => actor.user.roleAssignments.some(
    (grant) => grant.orgUnitId === unitId && grant.roleCode === role,
  ));
}

export function orgScope(actor: IntakeActor, roles?: RoleCode[]): Prisma.OrgUnitWhereInput {
  return { active: true, roleAssignments: { some: {
    userId: actor.user.id,
    ...(roles ? { roleCode: { in: roles } } : {}),
    user: { active: true, lockedAt: null, orgUnit: { active: true },
      sessions: { some: { id: actor.id, revokedAt: null, expiresAt: { gt: new Date() } } },
    },
  } } };
}

export const refused = () => new IntakeError("FORBIDDEN", "Vai trò hiện tại không có quyền thực hiện thao tác.");
export const missing = () => new IntakeError("NOT_FOUND", "Không tìm thấy dữ liệu trong phạm vi được phép.");

export function assertAnyRole(actor: IntakeActor, roles: RoleCode[]) {
  if (!actor.user.roleAssignments.some((grant) => roles.includes(grant.roleCode))) throw refused();
}

type EventSelection = Omit<EventFilters, "cursor" | "limit" | "includeTotal">;

function eventListWhere(actor: IntakeActor, filters: EventSelection): Prisma.CameraEventWhereInput {
  const { q, status, statusGroup, cameraSourceId, orgUnitId } = filters;
  const plate = q ? normalizePlate(q) : "";
  return {
    orgUnitId, orgUnit: orgScope(actor, eventReaders), cameraSourceId,
    status: statusGroup ? { in: awaitingVerificationStatuses } : status,
    detectedAt: vietnamDateRange(filters),
    ...(q ? { OR: [
      { locationText: { contains: q, mode: "insensitive" } },
      { sourceEventKey: { contains: q, mode: "insensitive" } },
      ...(plate ? [{ plateNormalized: { contains: plate } }] : []),
    ] } : {}),
  };
}

export async function summarizeEvents(db: AuthDb, actor: IntakeActor, filters: EventSelection) {
  assertAnyRole(actor, eventReaders);
  return db.cameraEvent.groupBy({ by: ["status"], where: eventListWhere(actor, filters), _count: { _all: true } });
}

export const eventSummary = {
  id: true, sourceEventKey: true, plateObserved: true, plateNormalized: true, vehicleTypeObserved: true,
  occurredAt: true, detectedAt: true, locationText: true, status: true, version: true, intakeRevision: true,
  cameraSource: { select: { id: true, label: true } },
  orgUnit: { select: { id: true, name: true } },
  _count: { select: { evidence: true } },
} satisfies Prisma.CameraEventSelect;

export async function listEvents(db: AuthDb, actor: IntakeActor, filters: EventFilters) {
  assertAnyRole(actor, eventReaders);
  const { cursor, limit, includeTotal } = filters;
  const where = eventListWhere(actor, filters);
  if (cursor && !await db.cameraEvent.findFirst({ where: { ...where, id: cursor }, select: { id: true } })) throw missing();
  const [rows, total] = await Promise.all([
    db.cameraEvent.findMany({
      where, orderBy: [{ detectedAt: "desc" }, { id: "desc" }], take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), select: eventSummary,
    }),
    includeTotal ? db.cameraEvent.count({ where }) : undefined,
  ]);
  const data = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  return { data, page: { hasMore, nextCursor: hasMore ? data.at(-1)?.id ?? null : null, ...(total !== undefined && { total }) } };
}

export const evidenceSummary = {
  id: true, mime: true, sizeBytes: true, sha256: true, capturedAt: true, revision: true, createdAt: true,
} satisfies Prisma.EvidenceFileSelect;

export async function requireEvent(db: AuthDb, actor: IntakeActor, id: string, roles: RoleCode[]) {
  const event = await db.cameraEvent.findFirst({ where: { id, orgUnit: orgScope(actor, roles) } });
  if (event) return event;
  const member = await db.cameraEvent.findFirst({
    where: { id, orgUnit: orgScope(actor) }, select: { id: true },
  });
  if (member) throw refused();
  throw missing();
}

export type StoredEvent = Awaited<ReturnType<typeof requireEvent>>;

export function requireVersion(event: StoredEvent, version: number) {
  if (event.version !== version) throw new IntakeError("CONFLICT_VERSION", "Bản ghi đã thay đổi. Vui lòng tải lại.");
}

export function requireStatus(event: StoredEvent, states: CameraEventStatus[]) {
  if (!states.includes(event.status)) throw new IntakeError("INVALID_TRANSITION", "Không thể thao tác ở trạng thái hiện tại.");
}

export async function recordEventAudit(db: AuthDb, options: {
  actor: IntakeActor; role: RoleCode; eventId: string; unitId: string; action: string;
  requestId: string; oldVersion?: number; newVersion?: number; oldStatus?: CameraEventStatus;
  newStatus?: CameraEventStatus; reason?: string; evidenceId?: string; duplicateOfEventId?: string;
  duplicateResolutionReason?: string;
}) {
  const { actor, role, eventId, unitId, action, requestId, reason, oldVersion, newVersion, oldStatus, newStatus,
    evidenceId, duplicateOfEventId, duplicateResolutionReason } = options;
  await db.auditLog.create({ data: {
    actorUserId: actor.user.id, effectiveRoleCode: role, orgUnitId: unitId,
    entityType: "CameraEvent", entityId: eventId, action, requestId, reason, oldVersion, newVersion,
    ...(oldStatus ? { beforeJson: { status: oldStatus } } : {}),
    ...(newStatus || evidenceId ? { afterJson: { status: newStatus, evidenceId, duplicateOfEventId, duplicateResolutionReason } } : {}),
  } });
}

export async function changeEvent(db: AuthDb, actor: IntakeActor, event: StoredEvent, data: Prisma.CameraEventUncheckedUpdateManyInput,
  audit: { role: RoleCode; action: string; requestId: string; status?: CameraEventStatus; reason?: string; evidenceId?: string; duplicateOfEventId?: string; duplicateResolutionReason?: string },
) {
  const { role, action, requestId, status, reason, evidenceId, duplicateOfEventId, duplicateResolutionReason } = audit;
  await db.$queryRaw`SELECT id FROM camera_events WHERE id = ${event.id}::uuid FOR NO KEY UPDATE`;
  await lockWriteIdentity(db, actor.id, actor.user.id);
  const result = await db.cameraEvent.updateMany({
    where: { id: event.id, version: event.version, orgUnit: orgScope(actor, [role]) },
    data: { ...data, ...(status ? { status } : {}), version: { increment: 1 } },
  });
  if (!result.count) {
    await requireEvent(db, actor, event.id, [role]);
    throw new IntakeError("CONFLICT_VERSION", "Bản ghi đã thay đổi. Vui lòng tải lại.");
  }
  const changed = { id: event.id, version: event.version + 1, status: status ?? event.status };
  await recordEventAudit(db, {
    actor, role, eventId: event.id, unitId: event.orgUnitId, action, requestId, reason, evidenceId, duplicateOfEventId, duplicateResolutionReason,
    oldStatus: event.status, newStatus: changed.status, oldVersion: event.version, newVersion: changed.version,
  });
  return changed;
}

export async function duplicateWarnings(db: AuthDb, actor: IntakeActor, event: StoredEvent) {
  const evidence = await db.evidenceFile.findMany({
    where: { eventId: event.id, event: { orgUnit: orgScope(actor, eventReaders) } },
    select: { sha256: true }, distinct: ["sha256"],
  });
  const checks: Prisma.CameraEventWhereInput[] = [{
    plateNormalized: event.plateNormalized, locationKey: event.locationKey,
    occurredAt: { gte: new Date(event.occurredAt.getTime() - 300_000), lte: new Date(event.occurredAt.getTime() + 300_000) },
  }];
  if (evidence.length) checks.push({ evidence: { some: { sha256: { in: evidence.map(({ sha256 }) => sha256) } } } });
  const rows = await db.cameraEvent.findMany({
    where: { id: { not: event.id }, orgUnitId: event.orgUnitId, orgUnit: orgScope(actor, eventReaders),
      status: { not: "DUPLICATE" }, OR: checks },
    select: { id: true, occurredAt: true, locationText: true, plateObserved: true, plateNormalized: true, locationKey: true },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 10,
  });
  return rows.map(({ plateNormalized, locationKey, ...row }) => ({
    ...row,
    signal: plateNormalized === event.plateNormalized && locationKey === event.locationKey &&
      Math.abs(row.occurredAt.getTime() - event.occurredAt.getTime()) <= 300_000 ? "METADATA" as const : "IMAGE" as const,
  }));
}
