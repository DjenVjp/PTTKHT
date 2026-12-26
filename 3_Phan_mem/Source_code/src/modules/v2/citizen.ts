import { z } from "zod";
import { CITIZEN_REFERENCE_REGEX } from "../../shared/admin-codes";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import { lockCaseAuthorization, lockScopedCase, requireLiveCaseSession } from "../cases/authorization-lock";
import { assigned, business, invalidState, requireCase, staleCase, type StoredCase } from "../cases/policy";
import { versionInput } from "../intake/contract";
import { refused, type IntakeActor } from "../intake/repository";
import { isV2Case, requireV2Staff } from "./scope";

export const linkCitizenInput = versionInput.extend({
  reference: z.string().trim().regex(CITIZEN_REFERENCE_REGEX),
});

const permitted = (row: StoredCase) => row.status === "UNDER_RESOLUTION" || row.status === "AWAITING_COMPLIANCE";
const citizenView = { reference: true, displayNameMock: true } as const;
const linkView = { citizen: { select: citizenView }, linkedAt: true, caseVersion: true } as const;
const driver = z.object({ driverReference: z.string(), driverNameMock: z.string() });

async function checkAccess(db: AuthDb, actor: IntakeActor, row: StoredCase) {
  await requireV2Staff(db, actor, row.orgUnitId);
  if (assigned(row, "PROCESSOR") !== actor.user.id || !await isV2Case(db, row.id, actor.user.id)) throw refused();
}

async function confirmations(db: AuthDb, caseId: string) {
  return db.procedureDraftConfirmation.findMany({
    where: { draft: { record: { caseId, kind: "PROCEDURE_DRAFT", sourceType: "SIMULATED" } } },
    orderBy: { confirmedAt: "desc" }, take: 2, select: { recordId: true, snapshot: true },
  });
}

export async function readCitizenLink(db: AuthDb, actor: IntakeActor, caseId: string) {
  const row = await requireCase(db, actor, caseId, ["PROCESSOR"]);
  await checkAccess(db, actor, row);
  const link = await db.v2CitizenCaseLink.findUnique({ where: { caseId }, select: linkView });
  if (link) return { link, expectedVersion: row.version, blocked: null, reference: null, name: null };
  const found = permitted(row) ? await confirmations(db, caseId) : [];
  const subject = found.length === 1 ? driver.safeParse(found[0].snapshot) : null;
  if (!subject?.success) return { link, expectedVersion: row.version, reference: null, name: null,
    blocked: "Cần một biên bản đã xác nhận đúng người điều khiển trước khi liên kết." };
  const citizen = await db.v2Citizen.findFirst({
    where: { reference: subject.data.driverReference, displayNameMock: subject.data.driverNameMock, orgUnitId: row.orgUnitId },
    select: citizenView,
  });
  return { link, expectedVersion: row.version, reference: citizen?.reference ?? null, name: citizen?.displayNameMock ?? null,
    blocked: citizen ? null : "Chưa có người dân giả lập khớp thông tin trên biên bản." };
}

export function linkCitizen(atomic: RunAuthTransaction, actor: IntakeActor, caseId: string,
  input: z.infer<typeof linkCitizenInput>, requestId: string) {
  return atomic(async (tx) => {
    const scoped = await lockScopedCase(tx, actor, caseId, "PROCESSOR");
    await lockCaseAuthorization(tx, actor, scoped.orgUnitId);
    await requireLiveCaseSession(tx, actor);
    const row = await requireCase(tx, actor, caseId, ["PROCESSOR"]);
    await checkAccess(tx, actor, row);
    const existing = await tx.v2CitizenCaseLink.findUnique({ where: { caseId }, select: linkView });
    if (existing) {
      if (existing.citizen.reference !== input.reference) throw business("Hồ sơ đã liên kết với một người điều khiển.");
      return { ...existing, replayed: true };
    }
    if (row.version !== input.expectedVersion) throw staleCase();
    if (!permitted(row)) throw invalidState();
    const records = await confirmations(tx, caseId);
    if (records.length !== 1) throw business("Cần một biên bản đã xác nhận để đối chiếu người điều khiển.");
    const subject = driver.safeParse(records[0].snapshot);
    const citizen = await tx.v2Citizen.findFirst({
      where: { reference: input.reference, orgUnitId: row.orgUnitId },
      select: { id: true, ...citizenView },
    });
    if (!citizen || !subject.success || subject.data.driverReference !== citizen.reference ||
      subject.data.driverNameMock !== citizen.displayNameMock) throw business("Mã người dân phải khớp người điều khiển trên biên bản đã xác nhận.");

    const caseVersion = row.version + 1;
    const changed = await tx.violationCase.updateMany({ where: { id: caseId, version: row.version },
      data: { version: caseVersion } });
    if (changed.count !== 1) throw staleCase();
    const link = await tx.v2CitizenCaseLink.create({ data: {
      caseId, citizenId: citizen.id, recordId: records[0].recordId, linkedById: actor.user.id, caseVersion,
    }, select: linkView });
    await tx.auditLog.create({ data: {
      actorUserId: actor.user.id, orgUnitId: row.orgUnitId, effectiveRoleCode: "PROCESSOR",
      entityType: "ViolationCase", entityId: caseId, action: "LINK_V2_CITIZEN", requestId,
      oldVersion: row.version, newVersion: caseVersion, afterJson: { citizenId: citizen.id, recordId: records[0].recordId },
    } });
    return { ...link, replayed: false };
  });
}
