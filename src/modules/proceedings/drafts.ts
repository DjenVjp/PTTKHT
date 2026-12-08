import type { AuthDb } from "../auth/repository";
import { missing } from "../intake/repository";
import type { EditInternalDraftInput } from "./contract";

export async function findInternalDraft(db: AuthDb, caseId: string, recordId: string) {
  const record = await db.proceedingRecord.findFirst({
    where: { id: recordId, caseId, kind: "PROCEDURE_DRAFT", draftRevisions: { some: {} } },
    select: { id: true, referenceMock: true, procedureCode: true,
      draftRevisions: { orderBy: { revision: "desc" }, take: 1, select: { revision: true } } },
  });
  if (!record) throw missing();
  return { id: record.id, referenceMock: record.referenceMock, procedureCode: record.procedureCode,
    revision: record.draftRevisions[0].revision };
}

export function appendInternalDraft(db: AuthDb, recordId: string, revision: number, caseVersion: number,
  savedById: string, draft: Pick<EditInternalDraftInput, "content" | "workDetails" | "notes" | "basisSource" | "evidenceIds">,
) {
  return db.procedureDraftRevision.create({
    data: {
      recordId, revision, caseVersion, savedById, savedAt: new Date(),
      content: draft.content, workDetails: draft.workDetails, notes: draft.notes,
      basisSource: draft.basisSource, basisStatus: draft.basisSource ? "UNVERIFIED" : null,
      evidenceCount: draft.evidenceIds.length,
      evidence: { createMany: { data: draft.evidenceIds.map((evidenceId) => ({ evidenceId })) } },
    },
    select: { revision: true, basisStatus: true },
  });
}
