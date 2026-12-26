import type { AuthDb } from "../auth/repository";
import { lockWriteIdentity } from "../auth/write-identity";
import { refused, type IntakeActor } from "../intake/repository";
import { lifecycleAuthorization } from "./lifecycle-activation";
import { demoQaEnabled } from "./demo-basis";
import { reviewBindingMatches, reviewFixtureAllowed } from "./review-activation";
import { getProjectProfile } from "../../shared/project-profile";

async function catalogAccount(db: AuthDb, actor: IntakeActor) {
  const unitId = actor.user.orgUnit.id;
  const account = await db.user.findFirst({
    where: {
      id: actor.user.id, orgUnitId: unitId, active: true, lockedAt: null, sourceType: "SIMULATED",
      orgUnit: { active: true, sourceType: "SIMULATED" },
    },
    select: {
      roleAssignments: { where: { orgUnitId: unitId, roleCode: { in: ["ADMIN", "APPROVER"] } }, select: { id: true, roleCode: true } },
      permissionGrants: { where: { orgUnitId: unitId, permissionCode: "LEGAL_REVIEW" }, select: { id: true } },
    },
  });
  const admin = account?.roleAssignments.some(({ roleCode }) => roleCode === "ADMIN") ?? false;
  const approver = account?.roleAssignments.find(({ roleCode }) => roleCode === "APPROVER");
  const grant = account?.permissionGrants[0];
  return { unitId, admin, approver, grant };
}

export async function demoReviewerAccess(db: AuthDb, actor: IntakeActor) {
  const { unitId, approver, grant } = await catalogAccount(db, actor);
  if (!approver || !grant || !reviewBindingMatches(process.env.QLPN_UC08_B2_REVIEW_BINDINGS, grant.id, approver.id) ||
      !await demoQaEnabled(db)) throw refused();
  return { unitId, grantId: grant.id, approverId: approver.id };
}

export async function catalogAccess(db: AuthDb, actor: IntakeActor) {
  const { unitId, admin, approver, grant } = await catalogAccount(db, actor);
  const fixture = approver && grant ? await reviewFixtureAllowed(db, grant.id, approver.id) : false;
  const reviewAuthorizationId = !fixture && approver && grant
    ? await lifecycleAuthorization(db, { userId: actor.user.id, unitId, grantId: grant.id, approverId: approver.id })
    : null;
  const verifyDemo = getProjectProfile() === "final-demo" && Boolean(approver && grant &&
    reviewBindingMatches(process.env.QLPN_UC08_B2_REVIEW_BINDINGS, grant.id, approver.id) && await demoQaEnabled(db));
  return { unitId, admin, review: fixture || reviewAuthorizationId !== null, reviewAuthorizationId, verifyDemo };
}

export async function requireCatalogAccess(db: AuthDb, actor: IntakeActor, duty: "read" | "admin" | "review") {
  const access = await catalogAccess(db, actor);
  const allowed = duty === "read" ? access.admin || access.review || access.verifyDemo : access[duty];
  if (!allowed) throw refused();
  return access;
}

export async function lockCatalogAccess(db: AuthDb, actor: IntakeActor, duty: "read" | "admin" | "review") {
  await lockWriteIdentity(db, actor.id, actor.user.id, actor.user.orgUnit.id);
  return requireCatalogAccess(db, actor, duty);
}
