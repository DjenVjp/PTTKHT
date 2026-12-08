import { z } from "zod";
import type { Prisma } from "../../../.local/prisma-client/client";
import type { CaseAssignmentDuty, CaseStatus, RoleCode } from "../../../.local/prisma-client/enums";
import type { AuthDb } from "../auth/repository";
import { IntakeError } from "../intake/errors";
import { missing, orgScope, refused, type IntakeActor } from "../intake/repository";
import { getProjectProfile } from "../../shared/project-profile";
import { caseIdInput, closeNoPenaltyAction, recoveryAction } from "./contract";

export const caseReaders: RoleCode[] = ["INTAKE", "VERIFIER", "PROCESSOR", "APPROVER"];
const authorityScope = z.strictObject({
  orgUnitIds: z.array(caseIdInput).min(1),
  internalTargetUnitIds: z.array(caseIdInput).optional(),
  externalTargets: z.array(z.string().trim().min(1).max(120)).optional(),
});
type AuthorityAction = "APPROVE_CASE" | "RETURN_FOR_VERIFICATION" | "ASSIGN_CASE" | "INTERNAL_TRANSFER" |
  "EXTERNAL_HANDOFF" | "APPROVE_NOTICE" | "RETURN_NOTICE" | "ISSUE_DECISION" | typeof recoveryAction | typeof closeNoPenaltyAction;
export type Authority = NonNullable<Awaited<ReturnType<typeof caseAuthority>>>;

export async function caseAuthority(db: AuthDb, userId: string, unitId: string, now = new Date()) {
  const grant = await db.roleAssignment.findFirst({
    where: {
      userId, orgUnitId: unitId, roleCode: "APPROVER", orgUnit: { active: true },
      user: { active: true, lockedAt: null, orgUnit: { active: true } },
      authorityProfile: { sourceType: "SIMULATED", effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
    },
    select: { authorityProfile: { select: { id: true, permittedActions: true, scopeConditions: true } } },
  });
  const profile = grant?.authorityProfile;
  if (!profile) return null;
  const scope = authorityScope.safeParse(profile.scopeConditions);
  if (!scope.success || !scope.data.orgUnitIds.includes(unitId)) return null;
  return { id: profile.id, actions: profile.permittedActions, ...scope.data };
}

export function authorityAllows(authority: Authority | null, action: AuthorityAction) {
  return authority?.actions.includes(action) ?? false;
}

export function requireAuthority(authority: Authority | null, action: AuthorityAction) {
  if (!authority || !authorityAllows(authority, action)) {
    throw new IntakeError("FORBIDDEN", "Bạn chưa có thẩm quyền mô phỏng cho thao tác này trong đơn vị.");
  }
  return authority;
}

export async function requireCase(
  db: AuthDb,
  actor: IntakeActor,
  id: string,
  roles = caseReaders,
  options?: { allowUnitRead?: boolean },
) {
  const scope = getProjectProfile() === "v2" && !options?.allowUnitRead ? { v2Workflow: { staffId: actor.user.id } } : {};
  const row = await db.violationCase.findFirst({
    where: { id, ...scope, orgUnit: orgScope(actor, roles) },
    include: { assignments: { where: { endedAt: null }, select: { id: true, duty: true, assignedToId: true } } },
  });
  if (row) return row;
  if (await db.violationCase.findFirst({ where: { id, ...scope, orgUnit: orgScope(actor) }, select: { id: true } })) throw refused();
  throw missing();
}

export type StoredCase = Awaited<ReturnType<typeof requireCase>>;

export async function lockCase(db: AuthDb, id: string) {
  await db.$queryRaw`SELECT id FROM violation_cases WHERE id = ${id}::uuid FOR UPDATE`;
}

export const assigned = (row: StoredCase, duty: "PROCESSOR" | "APPROVER") =>
  row.assignments.find((assignment) => assignment.duty === duty)?.assignedToId;

export const transferable = (status: CaseStatus) =>
  (["NEW", "PENDING_APPROVAL", "NOTIFICATION_PENDING"] as CaseStatus[]).includes(status);
export const assignable = (status: CaseStatus) => transferable(status) || status === "RETURNED_FOR_VERIFICATION";
export const recoverable = (status: CaseStatus) => status === "AWAITING_CONTACT" || status === "UNDER_RESOLUTION";

export function eligiblePeople(unitId: string, duty: CaseAssignmentDuty): Prisma.UserWhereInput {
  return { orgUnitId: unitId, active: true, lockedAt: null, orgUnit: { active: true },
    roleAssignments: { some: { orgUnitId: unitId, roleCode: duty } } };
}

export async function isEligiblePerson(db: AuthDb, unitId: string, duty: CaseAssignmentDuty, id: string) {
  return Boolean(await db.user.findFirst({ where: { id, ...eligiblePeople(unitId, duty) }, select: { id: true } }));
}

export const business = (message: string) => new IntakeError("BUSINESS_RULE_VIOLATION", message);
export const invalidState = () => new IntakeError("INVALID_TRANSITION", "Thao tác không phù hợp với trạng thái hồ sơ hiện tại.");
export const staleCase = () => new IntakeError("CONFLICT_VERSION", "Hồ sơ đã thay đổi. Vui lòng tải lại.");
