import type { Prisma } from "../../../.local/prisma-client/client";

export type AuthDb = Prisma.TransactionClient;
export type RunAuthTransaction = <T>(work: (db: AuthDb) => Promise<T>) => Promise<T>;

const activeAccount = { active: true, lockedAt: null, orgUnit: { active: true } } satisfies Prisma.UserWhereInput;

const accountSelection = {
  id: true,
  username: true,
  displayNameMock: true,
  orgUnit: { select: { id: true, code: true, name: true } },
  roleAssignments: {
    where: { orgUnit: { active: true } },
    select: { roleCode: true, orgUnitId: true },
    orderBy: { roleCode: "asc" },
  },
  permissionGrants: {
    where: { orgUnit: { active: true } },
    select: { permissionCode: true, orgUnitId: true },
  },
} satisfies Prisma.UserSelect;

export async function findAccountForLogin(db: AuthDb, id: string, passwordHash: string) {
  // Serialize session creation with local password rotation and account updates.
  await db.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
  return db.user.findFirst({ where: { id, passwordHash, ...activeAccount }, select: accountSelection });
}

function findActiveSession(db: AuthDb, where: Prisma.SessionWhereInput, now: Date) {
  return db.session.findFirst({
    where: { ...where, expiresAt: { gt: now }, revokedAt: null, user: activeAccount },
    select: { id: true, expiresAt: true, user: { select: accountSelection } },
  });
}

export function findLiveSession(db: AuthDb, tokenHash: string, now: Date) {
  return findActiveSession(db, { tokenHash }, now);
}

export async function isLiveSession(db: AuthDb, id: string, userId: string, now: Date) {
  const session = await findActiveSession(db, { id, userId }, now);
  return Boolean(session && homeRole(session.user));
}

export type Account = Prisma.UserGetPayload<{ select: typeof accountSelection }>;

export function homeRole(account: Account) {
  return account.roleAssignments.find((grant) => grant.orgUnitId === account.orgUnit.id)?.roleCode;
}

export function viewAccount(account: Account) {
  const unitRoles = account.roleAssignments
    .filter((grant) => grant.orgUnitId === account.orgUnit.id)
    .map((grant) => grant.roleCode);
  const legalReview = unitRoles.includes("APPROVER") && account.permissionGrants.some(
    (grant) => grant.orgUnitId === account.orgUnit.id && grant.permissionCode === "LEGAL_REVIEW",
  );
  return {
    id: account.id,
    username: account.username,
    displayName: account.displayNameMock,
    orgUnit: account.orgUnit,
    activeRole: unitRoles[0],
    roles: unitRoles,
    permissions: legalReview ? ["LEGAL_REVIEW"] : [],
  };
}

export function isProtectedAdminTarget(unitId: string, target: {
  roleAssignments: { roleCode: string; orgUnitId: string; authorityProfileId: string | null }[];
  permissionGrants: { id: string }[];
}) {
  return target.permissionGrants.length > 0 || target.roleAssignments.some((grant) =>
    grant.orgUnitId !== unitId || grant.roleCode === "APPROVER" || grant.authorityProfileId !== null);
}

export async function listUnitUsers(
  db: AuthDb, session: { id: string; userId: string }, unitId: string, cursor: string | undefined, limit: number,
) {
  const where: Prisma.UserWhereInput = {
    orgUnitId: unitId,
    orgUnit: {
      active: true,
      roleAssignments: {
        some: {
          userId: session.userId,
          roleCode: "ADMIN",
          user: {
            ...activeAccount,
            sessions: { some: { id: session.id, revokedAt: null, expiresAt: { gt: new Date() } } },
          },
        },
      },
    },
  };
  if (cursor && !await db.user.findFirst({ where: { ...where, id: cursor }, select: { id: true } })) {
    return null;
  }
  const users = await db.user.findMany({
    where,
    select: {
      id: true, username: true, displayNameMock: true, active: true, lockedAt: true, version: true,
      roleAssignments: { select: { roleCode: true, orgUnitId: true, authorityProfileId: true }, orderBy: { roleCode: "asc" } },
      permissionGrants: { select: { id: true }, take: 1 },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const hasMore = users.length > limit;
  const data = users.slice(0, limit).map(({ roleAssignments, permissionGrants, displayNameMock, active, lockedAt, ...user }) => ({
    ...user, active, locked: !active || lockedAt !== null, displayName: displayNameMock,
    roles: roleAssignments.filter((grant) => grant.orgUnitId === unitId).map(({ roleCode }) => roleCode),
    protected: isProtectedAdminTarget(unitId, { roleAssignments, permissionGrants }),
  }));
  return { data, page: { nextCursor: hasMore ? data.at(-1)?.id ?? null : null, hasMore } };
}
