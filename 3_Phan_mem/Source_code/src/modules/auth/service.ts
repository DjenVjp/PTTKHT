import type { RoleCode } from "../../../.local/prisma-client/enums";
import { verifyPassword } from "./password";
import { reserveLoginAttempt } from "./rate-limit";
import {
  findAccountForLogin,
  findLiveSession,
  homeRole,
  listUnitUsers,
  type Account,
  viewAccount,
  type AuthDb,
  type RunAuthTransaction,
} from "./repository";
import { digestSessionToken, newSessionToken, sessionSeconds } from "./session-token";

type ActiveSession = NonNullable<Awaited<ReturnType<typeof findLiveSession>>>;

function actorFields(session: ActiveSession, role = homeRole(session.user)) {
  return { actorUserId: session.user.id, orgUnitId: session.user.orgUnit.id, effectiveRoleCode: role };
}

export function createAuthService(db: AuthDb, atomic: RunAuthTransaction,
  eligible: (db: AuthDb, account: Account) => boolean | Promise<boolean> = (_db, account) => Boolean(homeRole(account))) {
  async function authenticate(token: string | undefined) {
    const digest = digestSessionToken(token);
    if (!digest) return null;
    const session = await findLiveSession(db, digest, new Date());
    return session && await eligible(db, session.user) ? session : null;
  }

  async function login(username: string, password: string, previousToken: string | undefined, requestId: string) {
    const retryAfter = await atomic((tx) => reserveLoginAttempt(tx, username));
    if (retryAfter) return { kind: "limited", retryAfter } as const;

    const candidate = await db.user.findUnique({
      where: { username },
      select: { id: true, passwordHash: true },
    });
    const passwordMatches = await verifyPassword(password, candidate?.passwordHash);

    return atomic(async (tx) => {
      const account = candidate && passwordMatches
        ? await findAccountForLogin(tx, candidate.id, candidate.passwordHash)
        : null;
      const role = account ? homeRole(account) : undefined;
      if (!account || !await eligible(tx, account)) {
        await tx.auditLog.create({ data: {
          action: "AUTH_LOGIN_FAILED", entityType: "User", entityId: candidate?.id ?? requestId,
          reason: passwordMatches ? "ACCOUNT_UNAVAILABLE" : "INVALID_CREDENTIALS", requestId,
        } });
        return { kind: "invalid" } as const;
      }

      const now = new Date();
      const token = newSessionToken();
      const tokenHash = digestSessionToken(token)!;
      const expiresAt = new Date(now.getTime() + sessionSeconds * 1_000);
      const previousDigest = digestSessionToken(previousToken);
      if (previousDigest) {
        await tx.session.updateMany({
          where: { userId: account.id, tokenHash: previousDigest, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      const session = await tx.session.create({
        data: { userId: account.id, tokenHash, createdAt: now, expiresAt },
        select: { id: true },
      });
      await tx.auditLog.create({ data: {
        action: "AUTH_LOGIN_SUCCEEDED", entityType: "Session", entityId: session.id,
        actorUserId: account.id, orgUnitId: account.orgUnit.id, effectiveRoleCode: role, requestId,
      } });
      return { kind: "ok", token, account: viewAccount(account) } as const;
    });
  }

  async function logout(token: string | undefined, requestId: string) {
    const digest = digestSessionToken(token);
    if (!digest) return false;
    return atomic(async (tx) => {
      const now = new Date();
      const session = await findLiveSession(tx, digest, now);
      if (!session || !await eligible(tx, session.user)) return false;
      const revoked = await tx.session.updateMany({
        where: { id: session.id, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now },
      });
      if (!revoked.count) return false;
      await tx.auditLog.create({ data: {
        ...actorFields(session), action: "AUTH_LOGOUT", entityType: "Session", entityId: session.id, requestId,
      } });
      return true;
    });
  }

  async function adminUsers(
    session: ActiveSession, unitId: string, cursor: string | undefined, limit: number, requestId: string,
  ) {
    const assignments = session.user.roleAssignments.filter((grant) => grant.orgUnitId === unitId);
    const adminRole: RoleCode = "ADMIN";
    const authorized = assignments.some((grant) => grant.roleCode === adminRole);
    return atomic(async (tx) => {
      if (!authorized) {
        await tx.auditLog.create({ data: {
          ...actorFields(session),
          action: "AUTH_ACCESS_DENIED", entityType: "OrgUnit", entityId: session.user.orgUnit.id, requestId,
          reason: assignments.length ? "MISSING_ROLE" : "OUTSIDE_UNIT_SCOPE",
        } });
        return { kind: assignments.length ? "forbidden" : "not-found" } as const;
      }
      const result = await listUnitUsers(tx, { id: session.id, userId: session.user.id }, unitId, cursor, limit);
      if (!result) return { kind: "not-found" } as const;
      await tx.auditLog.create({ data: {
        ...actorFields(session, adminRole), orgUnitId: unitId,
        action: "AUTH_ADMIN_SCOPE_READ", entityType: "OrgUnit", entityId: unitId, requestId,
      } });
      return { kind: "ok", result } as const;
    });
  }

  return { authenticate, login, logout, adminUsers };
}

export type AuthService = ReturnType<typeof createAuthService>;
