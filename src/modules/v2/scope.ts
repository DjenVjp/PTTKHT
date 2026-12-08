import { matchesQaConnection } from "../../shared/db/qa-target";
import { readProjectDatabaseUrl } from "../../shared/db/database-url";
import { getProjectProfile, getV2Target } from "../../shared/project-profile";
import type { AuthDb } from "../auth/repository";
import { refused, type IntakeActor } from "../intake/repository";

export async function v2Connection(db: AuthDb) {
  if (getProjectProfile() !== "v2") return false;
  const target = getV2Target();
  if (process.env.AUTH_ORIGIN !== "http://" + target.authority) return false;
  readProjectDatabaseUrl();
  return matchesQaConnection(db, target);
}

export async function requireV2Staff(db: AuthDb, actor: IntakeActor, orgUnitId: string) {
  if (actor.user.orgUnit.id !== orgUnitId || !await v2Connection(db)) throw refused();
  const staff = await db.v2WorkflowStaff.findFirst({
    where: { userId: actor.user.id, orgUnitId, orgUnit: { active: true, sourceType: "SIMULATED" },
      user: { orgUnitId, active: true, lockedAt: null, sourceType: "SIMULATED" } },
    select: { userId: true },
  });
  if (!staff) throw refused();
  return staff;
}

export async function isV2Case(db: AuthDb, caseId: string, staffId?: string) {
  return await v2Connection(db) && Boolean(await db.v2WorkflowCase.findFirst({
    where: { caseId, staffId, case: { sourceType: "SIMULATED" } }, select: { caseId: true },
  }));
}
