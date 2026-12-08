import type { AuthDb } from "../auth/repository";
import { readEvidence } from "../intake/evidence-storage";
import { IntakeError } from "../intake/errors";
import type { StoredEvent } from "../intake/repository";

export async function lockCaseSource(db: AuthDb, eventId: string) {
  await db.$queryRaw`SELECT id FROM camera_events WHERE id = ${eventId}::uuid FOR UPDATE`;
}

export async function verifiedCaseSource(db: AuthDb, event: StoredEvent) {
  if (event.status !== "VERIFIED") return null;
  const latest = await db.verification.findFirst({
    where: { eventId: event.id }, orderBy: { revision: "desc" },
    select: { revision: true, result: true, evidenceRevision: true,
      violationType: { select: { id: true, name: true } } },
  });
  if (latest?.result !== "VERIFIED" || !latest.violationType || latest.evidenceRevision < 1) return null;
  // Older Gate 4 revisions recorded the newest attachment even if an older intact image was examined.
  const evidence = await db.evidenceFile.findMany({
    where: { eventId: event.id, revision: { lte: latest.evidenceRevision } }, orderBy: { revision: "desc" },
  });
  for (const image of evidence) {
    try {
      await readEvidence(image);
    } catch (error) {
      if (error instanceof IntakeError) continue;
      throw error;
    }
    return {
      verificationRevision: latest.revision, violationTypeId: latest.violationType.id, violationName: latest.violationType.name,
      occurredAt: event.occurredAt, plateObserved: event.plateObserved, plateNormalized: event.plateNormalized,
      vehicleTypeObserved: event.vehicleTypeObserved, locationText: event.locationText,
    };
  }
  return null;
}
