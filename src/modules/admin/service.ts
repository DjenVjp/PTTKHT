import type { Prisma } from "../../../.local/prisma-client/client";
import { hashPassword } from "../auth/password";
import { isLiveSession, isProtectedAdminTarget, type AuthDb, type RunAuthTransaction } from "../auth/repository";
import { IntakeError } from "../intake/errors";
import { missing, refused, type IntakeActor } from "../intake/repository";
import { managedRoles, type AuditPage, type ChangeAccount, type ChangeUnit, type CreateAccount, type ManagedRole } from "./contract";

const unitFields = { id: true, code: true, name: true, contactPhoneMock: true, addressMock: true, version: true } as const;
const accountFields = { id: true, username: true, displayNameMock: true, active: true, lockedAt: true, version: true } as const;

const unitActions = ["ADMIN_UNIT_UPDATED"];
const accountActions = ["ADMIN_ACCOUNT_CREATED", "ADMIN_ACCOUNT_RENAMED", "ADMIN_ACCOUNT_LOCKED", "ADMIN_ACCOUNT_UNLOCKED",
  "ADMIN_ROLE_GRANTED", "ADMIN_ROLE_REVOKED", "AUTH_DEMO_PASSWORD_ROTATED"];

function accountView(row: Prisma.UserGetPayload<{ select: typeof accountFields }>) {
  const { displayNameMock, active, lockedAt, ...fields } = row;
  return { ...fields, displayName: displayNameMock, active: active && !lockedAt };
}

function requestedScope(actor: IntakeActor, requestedUnit?: string) {
  const unitId = actor.user.orgUnit.id;
  if (requestedUnit && requestedUnit !== unitId) throw missing();
  if (!actor.user.roleAssignments.some((grant) => grant.orgUnitId === unitId && grant.roleCode === "ADMIN")) throw refused();
  return unitId;
}

async function ensureScope(tx: AuthDb, actor: IntakeActor, unitId: string) {
  if (!await isLiveSession(tx, actor.id, actor.user.id, new Date())) {
    throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
  }
  const grants = await tx.roleAssignment.findMany({ where: {
    userId: actor.user.id, orgUnitId: unitId, orgUnit: { active: true, sourceType: "SIMULATED" },
    user: { orgUnitId: unitId, sourceType: "SIMULATED" },
  }, select: { roleCode: true } });
  if (!grants.some(({ roleCode }) => roleCode === "ADMIN")) throw refused();
  return managedRoles.filter((role) => grants.some(({ roleCode }) => roleCode === role));
}

function checkVersion(actual: number, expected: number) {
  if (actual !== expected) throw new IntakeError("CONFLICT_VERSION", "Dữ liệu đã thay đổi. Vui lòng tải lại.");
}

function writeAudit(tx: AuthDb, actor: IntakeActor, unitId: string, requestId: string,
  change: Pick<Prisma.AuditLogUncheckedCreateInput, "action" | "entityId" | "entityType" | "oldVersion" | "newVersion" |
    "beforeJson" | "afterJson">,
) {
  return tx.auditLog.create({ data: { ...change, actorUserId: actor.user.id, orgUnitId: unitId, effectiveRoleCode: "ADMIN", requestId } });
}

export function createAdminService(atomic: RunAuthTransaction) {
  // Business commands lock their subject before the user. Admin commands never lock a business subject.
  function inUnit<T>(actor: IntakeActor, unitId: string, options: { write?: boolean; target?: string },
    work: (tx: AuthDb, roles: ManagedRole[]) => Promise<T>,
  ) {
    const { write, target } = options;
    return atomic(async (tx) => {
      if (write) {
        await tx.$queryRaw`SELECT id FROM users WHERE org_unit_id = ${unitId}::uuid
          AND (id = ${actor.user.id}::uuid OR id = ${target ?? actor.user.id}::uuid) ORDER BY id FOR NO KEY UPDATE`;
        // Serialize active-admin counting and unit metadata changes.
        await tx.$queryRaw`SELECT id FROM org_units WHERE id = ${unitId}::uuid FOR NO KEY UPDATE`;
      } else {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor.user.id}::uuid FOR SHARE`;
      }
      await tx.$queryRaw`SELECT id FROM sessions WHERE id = ${actor.id}::uuid AND user_id = ${actor.user.id}::uuid FOR SHARE`;
      return work(tx, await ensureScope(tx, actor, unitId));
    });
  }

  function readUnit(actor: IntakeActor, requestedUnit?: string) {
    const unitId = requestedScope(actor, requestedUnit);
    return inUnit(actor, unitId, {}, async (tx, delegableRoles) => ({
      ...await tx.orgUnit.findUniqueOrThrow({ where: { id: unitId }, select: unitFields }), delegableRoles,
    }));
  }

  function changeUnit(actor: IntakeActor, requestedUnit: string | undefined, input: ChangeUnit, requestId: string) {
    const unitId = requestedScope(actor, requestedUnit);
    return inUnit(actor, unitId, { write: true }, async (tx) => {
      const unit = await tx.orgUnit.findUniqueOrThrow({ where: { id: unitId }, select: unitFields });
      checkVersion(unit.version, input.expectedVersion);
      const next = await tx.orgUnit.update({ where: { id: unitId }, select: unitFields, data: {
        name: input.name, addressMock: input.address, contactPhoneMock: input.phone, version: { increment: 1 },
      } });
      await writeAudit(tx, actor, unitId, requestId, { action: "ADMIN_UNIT_UPDATED", entityType: "OrgUnit", entityId: unitId,
        oldVersion: unit.version, newVersion: next.version,
        beforeJson: { name: unit.name, address: unit.addressMock, phone: unit.contactPhoneMock },
        afterJson: { name: next.name, address: next.addressMock, phone: next.contactPhoneMock },
      });
      return next;
    });
  }

  async function createAccount(actor: IntakeActor, input: CreateAccount, requestId: string) {
    const unitId = requestedScope(actor, input.orgUnitId);
    const passwordHash = await hashPassword(input.password);
    return inUnit(actor, unitId, { write: true }, async (tx) => {
      const [row] = await tx.user.createManyAndReturn({ skipDuplicates: true, select: accountFields, data: {
        orgUnitId: unitId, username: input.username, displayNameMock: input.displayName, passwordHash,
      } });
      if (!row) throw new IntakeError("INVALID_TRANSITION", "Không thể sử dụng tên đăng nhập này.");
      await writeAudit(tx, actor, unitId, requestId, { action: "ADMIN_ACCOUNT_CREATED", entityType: "User",
        entityId: row.id, newVersion: row.version, afterJson: { active: true },
      });
      return accountView(row);
    });
  }

  function changeAccount(actor: IntakeActor, id: string, input: ChangeAccount, requestId: string) {
    const unitId = requestedScope(actor);
    return inUnit(actor, unitId, { write: true, target: id }, async (tx, delegableRoles) => {
      const target = await tx.user.findFirst({ where: { id, orgUnitId: unitId, sourceType: "SIMULATED" }, select: {
        ...accountFields, permissionGrants: { select: { id: true }, take: 1 },
        roleAssignments: { select: { id: true, roleCode: true, orgUnitId: true, authorityProfileId: true } },
      } });
      if (!target) throw missing();
      const isAdmin = target.roleAssignments.some(({ roleCode }) => roleCode === "ADMIN");
      if (isProtectedAdminTarget(unitId, target)) throw refused();
      checkVersion(target.version, input.expectedVersion);
      const active = target.active && !target.lockedAt;
      let action: string;
      let fields: Prisma.UserUpdateInput = {};
      let beforeJson: Prisma.InputJsonObject;
      let afterJson: Prisma.InputJsonObject;

      if (input.action === "RENAME") {
        action = "ADMIN_ACCOUNT_RENAMED";
        fields = { displayNameMock: input.displayName };
        beforeJson = { displayName: target.displayNameMock };
        afterJson = { displayName: input.displayName };
      } else if (input.action === "LOCK" || input.action === "UNLOCK") {
        const locking = input.action === "LOCK";
        if (!locking && target.roleAssignments.some(({ roleCode }) => !delegableRoles.some((role) => role === roleCode))) {
          throw refused();
        }
        if (locking !== active) throw new IntakeError("INVALID_TRANSITION", "Trạng thái tài khoản đã thay đổi. Vui lòng tải lại.");
        if (locking && isAdmin && !await tx.user.findFirst({ where: {
          id: { not: id }, orgUnitId: unitId, active: true, lockedAt: null, sourceType: "SIMULATED",
          roleAssignments: { some: { orgUnitId: unitId, roleCode: "ADMIN" } },
        }, select: { id: true } })) {
          throw new IntakeError("BUSINESS_RULE_VIOLATION", "Đơn vị cần giữ ít nhất một quản trị viên đang hoạt động.");
        }
        action = locking ? "ADMIN_ACCOUNT_LOCKED" : "ADMIN_ACCOUNT_UNLOCKED";
        const now = new Date();
        fields = { active: !locking, lockedAt: locking ? now : null };
        if (locking) {
          await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
        }
        beforeJson = { active };
        afterJson = { active: !locking };
      } else {
        const { role } = input;
        if (id === actor.user.id || isAdmin || !delegableRoles.includes(role)) throw refused();
        const grant = target.roleAssignments.find(({ roleCode }) => roleCode === role);
        const granting = input.action === "GRANT_ROLE";
        if (granting === Boolean(grant)) throw new IntakeError("INVALID_TRANSITION", "Vai trò đã thay đổi. Vui lòng tải lại.");
        if (grant) await tx.roleAssignment.delete({ where: { id: grant.id } });
        else await tx.roleAssignment.create({ data: { userId: id, orgUnitId: unitId, roleCode: role } });
        action = granting ? "ADMIN_ROLE_GRANTED" : "ADMIN_ROLE_REVOKED";
        beforeJson = { role, assigned: Boolean(grant) };
        afterJson = { role, assigned: granting };
      }
      const row = await tx.user.update({ where: { id }, select: accountFields, data: { ...fields, version: { increment: 1 } } });
      await writeAudit(tx, actor, unitId, requestId, { action, entityType: "User", entityId: id,
        oldVersion: target.version, newVersion: row.version, beforeJson, afterJson,
      });
      return accountView(row);
    });
  }

  function listAudit(actor: IntakeActor, { orgUnitId, cursor, limit }: AuditPage) {
    const unitId = requestedScope(actor, orgUnitId);
    return inUnit(actor, unitId, {}, async (tx) => {
      const where: Prisma.AuditLogWhereInput = { orgUnitId: unitId, OR: [
        { entityType: "User", action: { in: accountActions } },
        { entityType: "OrgUnit", action: { in: unitActions } },
      ] };
      const anchor = cursor && await tx.auditLog.findFirst({ where: { ...where, id: cursor }, select: { id: true, occurredAt: true } });
      if (cursor && !anchor) throw missing();
      const rows = await tx.auditLog.findMany({
        where: anchor ? { AND: [where, { OR: [
          { occurredAt: { lt: anchor.occurredAt } }, { occurredAt: anchor.occurredAt, id: { lt: anchor.id } },
        ] }] } : where,
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: limit + 1,
        select: { id: true, action: true, entityType: true, entityId: true, actorUserId: true, effectiveRoleCode: true,
          occurredAt: true, requestId: true, oldVersion: true, newVersion: true },
      });
      const data = rows.slice(0, limit).map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() }));
      return { data, page: { nextCursor: rows.length > limit ? data[limit - 1].id : null } };
    });
  }

  return { readUnit, changeUnit, createAccount, changeAccount, listAudit };
}
