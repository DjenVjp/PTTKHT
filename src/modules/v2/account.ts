import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../../.local/prisma-client/client";
import { getProjectDatabase } from "../../shared/db/client";
import { hashPassword } from "../auth/password";
import { reserveCitizenRegistration } from "../auth/rate-limit";
import type { Account, AuthDb, RunAuthTransaction } from "../auth/repository";
import { createAuthService } from "../auth/service";
import { IntakeError } from "../intake/errors";
import { missing } from "../intake/repository";
import { v2Connection } from "./scope";

export const citizenCookie = process.env.QLPN_V2_DATASET === "realistic" ? "qlpn_v24_citizen" : "qlpn_v2_citizen";
export const citizenRegistration = z.strictObject({
  username: z.string().trim().toLowerCase().regex(/^demo\.[a-z0-9][a-z0-9._-]{2,47}$/),
  password: z.string().min(12).refine((value) => Buffer.byteLength(value, "utf8") <= 512),
});

export function citizenIdentity(userId: string, unitId: string, sessionId?: string) {
  return {
    userId, orgUnitId: unitId, orgUnit: { active: true, sourceType: "SIMULATED" },
    user: { orgUnitId: unitId, active: true, lockedAt: null, sourceType: "SIMULATED",
      roleAssignments: { none: {} }, permissionGrants: { none: {} },
      ...(sessionId && { sessions: { some: { id: sessionId, revokedAt: null, expiresAt: { gt: new Date() } } } }),
    },
  } satisfies Prisma.V2CitizenWhereInput;
}

async function eligibleCitizen(db: AuthDb, account: Account) {
  return account.roleAssignments.length === 0 && await v2Connection(db) &&
    Boolean(await db.v2Citizen.findFirst({
      where: citizenIdentity(account.id, account.orgUnit.id), select: { id: true },
    }));
}

export function getCitizenAuth() {
  const db = getProjectDatabase();
  return createAuthService(db, (work) => db.$transaction(work), eligibleCitizen);
}

export async function registerCitizen(db: AuthDb, atomic: RunAuthTransaction,
  input: z.infer<typeof citizenRegistration>, requestId: string) {
  if (!await v2Connection(db)) throw missing();
  const retryAfter = await atomic(reserveCitizenRegistration);
  if (retryAfter) return { retryAfter };
  const passwordHash = await hashPassword(input.password);
  const identity = randomBytes(10);
  const reference = "ND-HN-" + identity.toString("hex").toUpperCase();
  const familyNames = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Bùi"];
  const middleNames = ["Thanh", "Minh", "Ngọc", "Hồng", "Thảo", "Khánh", "An"];
  const givenNames = ["Chi", "Giang", "Hà", "Nam", "Bình", "Vân", "Linh", "Tú"];
  const displayNameMock = [familyNames[identity[0] % familyNames.length], middleNames[identity[1] % middleNames.length],
    givenNames[identity[2] % givenNames.length]].join(" ");
  try {
    const data = await atomic(async (tx) => {
      if (!await v2Connection(tx)) throw missing();
      const unit = await tx.orgUnit.findFirst({ where: { code: "UNIT_V2_SIM", active: true, sourceType: "SIMULATED" },
        select: { id: true } });
      if (!unit) throw missing();
      const user = await tx.user.create({ data: { username: input.username, passwordHash, displayNameMock,
        orgUnitId: unit.id }, select: { id: true } });
      const citizen = await tx.v2Citizen.create({ data: { id: randomUUID(), userId: user.id,
        orgUnitId: unit.id, reference, displayNameMock }, select: { id: true, reference: true, displayNameMock: true } });
      await tx.auditLog.create({ data: { actorUserId: user.id, orgUnitId: unit.id, action: "REGISTER_V2_CITIZEN",
        entityType: "V2Citizen", entityId: citizen.id, requestId, afterJson: { reference } } });
      return { reference: citizen.reference, displayName: citizen.displayNameMock };
    });
    return { data };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new IntakeError("CONFLICT_VERSION", "Tên đăng nhập này đã được dùng. Hãy chọn tên giả lập khác.");
    }
    throw error;
  }
}
