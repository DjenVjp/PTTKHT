import type { AuthDb } from "../auth/repository";
import { getProjectProfile } from "../../shared/project-profile";
import { orgScope, type IntakeActor } from "../intake/repository";
import { caseReaders } from "./policy";

export async function eventCaseLink(db: AuthDb, actor: IntakeActor, eventId: string) {
  const v2 = getProjectProfile() === "v2";
  const linked = await db.violationCase.findFirst({
    where: { eventId, orgUnit: orgScope(actor, caseReaders) },
    select: {
      id: true,
      caseNumber: true,
      v2Workflow: { select: { staffId: true, staff: { select: { user: { select: { displayNameMock: true } } } } } },
      assignments: {
        where: { duty: "PROCESSOR" },
        orderBy: [{ endedAt: { sort: "desc", nulls: "first" } }, { assignedAt: "desc" }],
        take: 1,
        select: { assignedTo: { select: { displayNameMock: true } } },
      },
    },
  });
  const exists = linked !== null ||
    await db.violationCase.findUnique({ where: { eventId }, select: { id: true } }) !== null;
  const linkedCase = linked ? { id: linked.id, caseNumber: linked.caseNumber } : null;
  const v2ReadOnly = Boolean(v2 && linked && (!linked.v2Workflow || linked.v2Workflow.staffId !== actor.user.id));
  const readOnlyOwnerName = v2ReadOnly
    ? (linked?.v2Workflow?.staff.user.displayNameMock ?? linked?.assignments[0]?.assignedTo.displayNameMock ?? null)
    : null;
  return { linkedCase, exists, v2ReadOnly, readOnlyOwnerName };
}

export async function isColleagueLockedV2Event(db: AuthDb, eventId: string, actor: IntakeActor) {
  if (getProjectProfile() !== "v2") return false;
  const linked = await db.violationCase.findUnique({
    where: { eventId },
    select: { v2Workflow: { select: { staffId: true } } },
  });
  return Boolean(linked && (!linked.v2Workflow || linked.v2Workflow.staffId !== actor.user.id));
}

export async function canReopenLinkedEvent(db: AuthDb, eventId: string, actor?: IntakeActor) {
  const linked = await db.violationCase.findUnique({
    where: { eventId },
    select: {
      status: true,
      verificationRevision: true,
      ...(actor && getProjectProfile() === "v2" && { v2Workflow: { select: { staffId: true } } }),
    },
  });
  if (!linked) return true;
  if (actor && getProjectProfile() === "v2") {
    const workflow = "v2Workflow" in linked ? linked.v2Workflow : null;
    if (!workflow || workflow.staffId !== actor.user.id) return false;
  }
  if (linked.status !== "RETURNED_FOR_VERIFICATION") return false;
  const latest = await db.verification.findFirst({
    where: { eventId }, orderBy: { revision: "desc" }, select: { revision: true },
  });
  return latest?.revision === linked.verificationRevision;
}
