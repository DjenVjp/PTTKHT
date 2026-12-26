import { Prisma } from "../../../.local/prisma-client/client";
import type { RoleCode } from "../../../.local/prisma-client/enums";
import { isLiveSession, type AuthDb } from "../auth/repository";
import { IntakeError } from "../intake/errors";
import type { IntakeActor } from "../intake/repository";
import { lockCase, requireCase } from "./policy";

const idsSql = (ids: string[]) => Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));

export async function requireLiveCaseSession(db: AuthDb, actor: IntakeActor, now = new Date()) {
  if (!await isLiveSession(db, actor.id, actor.user.id, now)) {
    throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
  }
}

export async function lockScopedCase(db: AuthDb, actor: IntakeActor, id: string, role: RoleCode) {
  async function scoped() {
    try {
      return await requireCase(db, actor, id, [role]);
    } catch (error) {
      if (error instanceof IntakeError) await requireLiveCaseSession(db, actor);
      throw error;
    }
  }
  await scoped();
  await lockCase(db, id);
  return scoped();
}

// Call after locking the Case. Grant writers must take the same parent user lock
// before inserting or changing membership, including when the grant is absent.
export async function lockCaseAuthorization(db: AuthDb, actor: IntakeActor, unitId: string, options?: {
  approver?: boolean;
  submittedById?: string;
  recovery?: { oldProcessorId?: string; replacementId: string };
}) {
  const recovery = options?.recovery;
  const knownUsers = recovery?.oldProcessorId ? [actor.user.id, recovery.oldProcessorId] : [actor.user.id];
  if (options?.submittedById) knownUsers.push(options.submittedById);
  // Do not lock a client-supplied candidate outside the Case's unit.
  const candidate = recovery ? Prisma.sql`OR (id = ${recovery.replacementId}::uuid AND org_unit_id = ${unitId}::uuid)` : Prisma.empty;
  const users = await db.$queryRaw<{ id: string; unitId: string }[]>`
    SELECT id, org_unit_id AS "unitId" FROM users
    WHERE id IN (${idsSql(knownUsers)}) ${candidate} ORDER BY id FOR NO KEY UPDATE
  `;
  const unitIds = [unitId, ...users.map((user) => user.unitId)];
  await db.$queryRaw`SELECT id FROM org_units WHERE id IN (${idsSql(unitIds)}) ORDER BY id FOR SHARE`;
  const grants = await db.$queryRaw<{ userId: string; unitId: string; role: RoleCode; profileId: string | null }[]>`
    SELECT user_id AS "userId", org_unit_id AS "unitId", role_code AS role, authority_profile_id AS "profileId"
    FROM user_roles WHERE user_id IN (${idsSql(knownUsers.concat(users.map((user) => user.id)))})
    ORDER BY id FOR SHARE
  `;
  if (options?.approver || recovery) {
    const profileId = grants.find((grant) =>
      grant.userId === actor.user.id && grant.unitId === unitId && grant.role === "APPROVER")?.profileId;
    if (profileId) await db.$queryRaw`SELECT id FROM authority_profiles WHERE id = ${profileId}::uuid FOR SHARE`;
  }
  await db.$queryRaw`SELECT id FROM sessions WHERE id = ${actor.id}::uuid AND user_id = ${actor.user.id}::uuid FOR SHARE`;
  return users;
}
