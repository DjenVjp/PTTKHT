import type { AuthDb } from "../auth/repository";
import type { StoredCase } from "../cases/policy";
import { readEvidence } from "../intake/evidence-storage";
import { IntakeError } from "../intake/errors";

async function caseEvidenceScope(db: AuthDb, row: Pick<StoredCase, "eventId" | "verificationRevision">) {
  const verification = await db.verification.findUnique({
    where: { eventId_revision: { eventId: row.eventId, revision: row.verificationRevision } },
    select: { evidenceRevision: true },
  });
  return verification && { eventId: row.eventId, revision: { lte: verification.evidenceRevision } };
}

export async function caseEvidenceOptions(db: AuthDb, row: Pick<StoredCase, "eventId" | "verificationRevision">) {
  const where = await caseEvidenceScope(db, row);
  if (!where) return [];
  return db.evidenceFile.findMany({
    where, orderBy: { revision: "desc" },
    select: { id: true, revision: true, capturedAt: true },
  });
}

export async function intactCaseEvidence(db: AuthDb, row: StoredCase, ids: string[]) {
  if (!ids.length) return [];
  const where = await caseEvidenceScope(db, row);
  if (!where) return null;
  const images = await db.evidenceFile.findMany({
    where: { ...where, id: { in: ids } },
    select: { id: true, revision: true, storageKey: true, sizeBytes: true, sha256: true },
  });
  if (images.length !== ids.length) return null;
  try {
    for (const image of images) await readEvidence(image);
  } catch (error) {
    if (error instanceof IntakeError) return null;
    throw error;
  }
  return images.map(({ id, revision }) => ({ id, revision }));
}
