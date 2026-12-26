import type { Prisma } from "../../../.local/prisma-client/client";
import type { AuthDb } from "../auth/repository";
import { IntakeError } from "../intake/errors";
import { missing, type IntakeActor } from "../intake/repository";
import { citizenIdentity } from "./account";
import { v2Connection } from "./scope";

export async function requireCitizen(db: AuthDb, actor: IntakeActor) {
  if (!await v2Connection(db)) throw missing();
  const citizen = await db.v2Citizen.findFirst({
    where: citizenIdentity(actor.user.id, actor.user.orgUnit.id, actor.id),
    select: { id: true, reference: true, displayNameMock: true },
  });
  if (!citizen) throw new IntakeError("UNAUTHENTICATED", "Phiên người dân đã hết hạn. Hãy đăng nhập lại.");
  return citizen;
}

export const ownedCases = (actor: IntakeActor) => ({
  orgUnitId: actor.user.orgUnit.id,
  sourceType: "SIMULATED",
  v2Workflow: { citizenLink: { citizen: citizenIdentity(actor.user.id, actor.user.orgUnit.id, actor.id) } },
} satisfies Prisma.ViolationCaseWhereInput);

export async function requireOwnedCase(db: AuthDb, actor: IntakeActor, id: string) {
  const row = await db.violationCase.findFirst({
    where: { id, ...ownedCases(actor) },
    include: { v2Workflow: { select: { citizenLink: { select: { recordId: true, linkedAt: true } } } } },
  });
  const link = row?.v2Workflow?.citizenLink;
  if (!row || !link) throw missing();
  return { row, link };
}
