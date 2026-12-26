import type { AuthDb } from "../auth/repository";
import { requireLiveCaseSession } from "../cases/authorization-lock";
import { assigned, caseAuthority, isEligiblePerson, requireCase, staleCase, type StoredCase } from "../cases/policy";
import { refused, type IntakeActor } from "../intake/repository";
import { publicationReviewInput, type PublicationReview } from "./edition-contract";

type PublicationDuty = "PROCESSOR" | "APPROVER";

export async function eligiblePublicationAssignee(db: AuthDb, actor: IntakeActor, row: StoredCase, role: PublicationDuty, readClosed = false) {
  const holdsDuty = readClosed && row.closedAt ? Boolean(await db.caseAssignment.findFirst({
    where: { caseId: row.id, duty: role, assignedToId: actor.user.id, endedAt: row.closedAt }, select: { id: true },
  })) : assigned(row, role) === actor.user.id;
  return holdsDuty && await isEligiblePerson(db, row.orgUnitId, role, actor.user.id);
}

// Eligibility only. A future caller must hold the Case/authorization locks and enforce the policy gate independently.
export async function requirePublicationReviewAuthority(db: AuthDb, actor: IntakeActor, caseId: string, review: PublicationReview) {
  const now = new Date();
  await requireLiveCaseSession(db, actor, now);
  const row = await requireCase(db, actor, caseId, ["APPROVER"]);
  const input = publicationReviewInput.safeParse(review);
  const authority = await caseAuthority(db, actor.user.id, row.orgUnitId, now);
  if (!input.success || !await eligiblePublicationAssignee(db, actor, row, "APPROVER") ||
      !authority?.actions.includes(input.data.action)) throw refused();

  if ("submission" in input.data) {
    const { submittedById, submittedAssignmentId } = input.data.submission;
    if (submittedById === actor.user.id) throw refused();
    if (!row.assignments.some(({ id, duty, assignedToId }) =>
      id === submittedAssignmentId && duty === "PROCESSOR" && assignedToId === submittedById) ||
        !await isEligiblePerson(db, row.orgUnitId, "PROCESSOR", submittedById)) throw staleCase();
  }
  return authority.id;
}
