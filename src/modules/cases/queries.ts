import type { Prisma } from "../../../.local/prisma-client/client";
import type { CaseAssignmentDuty } from "../../../.local/prisma-client/enums";
import { getProjectProfile } from "../../shared/project-profile";
import { vietnamDateRange } from "../../shared/vietnam-date-range";
import type { AuthDb } from "../auth/repository";
import { normalizePlate } from "../intake/contract";
import { assertAnyRole, eventReaders, orgScope, roleInUnit, type IntakeActor } from "../intake/repository";
import { activeNotice, activeNoticeTransferBlock } from "../notifications/activity";
import { closedCaseStatuses, recoveryAction, type CaseFilter } from "./contract";
import {
  assignable, assigned, authorityAllows, caseAuthority, caseReaders, eligiblePeople, isEligiblePerson,
  recoverable, requireCase, staleCase, transferable, type StoredCase,
} from "./policy";

const person = { id: true, displayNameMock: true } as const;
const unit = { id: true, name: true } as const;
const listing = {
  id: true, caseNumber: true, plateObserved: true, vehicleTypeObserved: true, violationName: true,
  occurredAt: true, status: true, orgUnit: { select: unit },
  assignments: {
    where: { duty: "PROCESSOR" },
    orderBy: [{ endedAt: { sort: "desc", nulls: "first" } }, { assignedAt: "desc" }],
    take: 1,
    select: { assignedTo: { select: person } },
  },
  v2Workflow: { select: { staff: { select: { user: { select: person } } } } },
} satisfies Prisma.ViolationCaseSelect;

const ordering = {
  opened_desc: [{ openedAt: "desc" }, { id: "desc" }],
  occurred_desc: [{ occurredAt: "desc" }, { id: "desc" }],
  occurred_asc: [{ occurredAt: "asc" }, { id: "asc" }],
  number_asc: [{ caseNumber: "asc" }],
  number_desc: [{ caseNumber: "desc" }],
} satisfies Record<CaseFilter["sort"], Prisma.ViolationCaseOrderByWithRelationInput[]>;

export function compareCaseNumber(left: string, right: string) {
  const split = (value: string) => {
    const match = /^(.*?)(\d+)$/.exec(value);
    return match ? { prefix: match[1], num: Number.parseInt(match[2], 10) } : null;
  };
  const a = split(left);
  const b = split(right);
  if (a && b && a.prefix === b.prefix && a.num !== b.num) return a.num - b.num;
  return left.localeCompare(right, "vi", { numeric: true });
}

const containsText = (q: string) => q.replace(/[\\%_]/g, "\\$&");

type CaseSelection = Omit<CaseFilter, "page" | "limit" | "sort">;

function caseListWhere(actor: IntakeActor, filters: CaseSelection): Prisma.ViolationCaseWhereInput {
  const { q, status, statusGroup, vehicleType, orgUnitId, assignedTo } = filters;
  const plate = q ? normalizePlate(q) : "";
  const andClauses: Prisma.ViolationCaseWhereInput[] = [];
  if (assignedTo) {
    if (getProjectProfile() === "v2") {
      andClauses.push({
        OR: [
          { assignments: { some: { endedAt: null, duty: "PROCESSOR", assignedToId: assignedTo } } },
          { v2Workflow: { staffId: assignedTo } },
        ],
      });
    } else {
      andClauses.push({ assignments: { some: { endedAt: null, duty: "PROCESSOR", assignedToId: assignedTo } } });
    }
  }
  if (q) {
    andClauses.push({
      OR: [
        { caseNumber: { contains: containsText(q), mode: "insensitive" } },
        { violationName: { contains: containsText(q), mode: "insensitive" } },
        ...(plate ? [{ plateNormalized: { contains: containsText(plate) } }] : []),
      ],
    });
  }
  return {
    orgUnitId, orgUnit: orgScope(actor, caseReaders), vehicleTypeObserved: vehicleType,
    status: statusGroup ? { in: closedCaseStatuses } : status,
    occurredAt: vietnamDateRange(filters),
    ...(andClauses.length ? { AND: andClauses } : {}),
  };
}

export async function summarizeCases(db: AuthDb, actor: IntakeActor, filters: CaseSelection) {
  assertAnyRole(actor, caseReaders);
  return db.violationCase.groupBy({ by: ["status"], where: caseListWhere(actor, filters), _count: { _all: true } });
}

export async function listCases(db: AuthDb, actor: IntakeActor, filters: CaseFilter) {
  assertAnyRole(actor, caseReaders);
  const { page, limit, sort } = filters;
  const scope = orgScope(actor, caseReaders);
  const where = caseListWhere(actor, filters);
  const naturalNumberSort = sort === "number_asc" || sort === "number_desc";
  const [rows, total, units, assignees] = await Promise.all([
    naturalNumberSort
      ? (async () => {
        const candidates = await db.violationCase.findMany({ where, select: { id: true, caseNumber: true } });
        candidates.sort((a, b) => sort === "number_desc"
          ? compareCaseNumber(b.caseNumber, a.caseNumber)
          : compareCaseNumber(a.caseNumber, b.caseNumber));
        const pageIds = candidates.slice((page - 1) * limit, page * limit).map(({ id }) => id);
        if (!pageIds.length) return [];
        const fetched = await db.violationCase.findMany({ where: { id: { in: pageIds } }, select: listing });
        const byId = new Map(fetched.map((row) => [row.id, row]));
        return pageIds.map((id) => byId.get(id)).filter((row): row is NonNullable<typeof row> => Boolean(row));
      })()
      : db.violationCase.findMany({ where, select: listing, orderBy: ordering[sort], skip: (page - 1) * limit, take: limit }),
    db.violationCase.count({ where }),
    db.orgUnit.findMany({ where: scope, select: unit, orderBy: { code: "asc" } }),
    db.user.findMany({ where: { orgUnit: scope, caseAssignments: { some: {
      duty: "PROCESSOR", case: { orgUnit: scope },
    } } }, select: person, orderBy: { displayNameMock: "asc" } }),
  ]);
  return {
    data: rows.map(({ assignments, v2Workflow, ...row }) => ({
      ...row,
      processor: v2Workflow?.staff.user ?? assignments[0]?.assignedTo ?? null,
    })),
    page: { number: page, limit, total, hasMore: page * limit < total },
    filters: { units, assignees },
  };
}

async function peopleInUnit(db: AuthDb, unitId: string, duty: CaseAssignmentDuty) {
  const candidates = await db.user.findMany({ where: eligiblePeople(unitId, duty),
    select: person, orderBy: { displayNameMock: "asc" } });
  if (duty === "PROCESSOR") return candidates;
  const candidatesWithAuthority = await Promise.all(candidates.map(async (candidate) => {
    const authority = await caseAuthority(db, candidate.id, unitId);
    return authorityAllows(authority, "APPROVE_CASE") && authorityAllows(authority, "RETURN_FOR_VERIFICATION") ? candidate : null;
  }));
  return candidatesWithAuthority.filter((candidate) => candidate !== null);
}

async function processorRecoveryOptions(db: AuthDb, actor: IntakeActor, row: StoredCase) {
  const oldProcessorId = assigned(row, "PROCESSOR");
  if (!oldProcessorId) return { block: "Hồ sơ không có phân công xử lý đang mở để khôi phục.", processors: [] };
  if (await isEligiblePerson(db, row.orgUnitId, "PROCESSOR", oldProcessorId)) {
    return { block: "Người được giao xử lý vẫn đủ điều kiện.", processors: [] };
  }
  const processors = await db.user.findMany({
    where: { ...eligiblePeople(row.orgUnitId, "PROCESSOR"), id: { notIn: [actor.user.id, oldProcessorId] } },
    select: person, orderBy: [{ displayNameMock: "asc" }, { id: "asc" }],
  });
  return { block: processors.length ? null : "Chưa có người xử lý thay thế đủ điều kiện trong đơn vị.", processors };
}

export async function caseDetail(db: AuthDb, actor: IntakeActor, id: string) {
  const row = await requireCase(db, actor, id, caseReaders, { allowUnitRead: true });
  const { orgUnitId, eventId } = row;
  const auditAvailable = Boolean(roleInUnit(actor, orgUnitId, ["VERIFIER", "PROCESSOR", "APPROVER"]));
  const authority = roleInUnit(actor, orgUnitId, ["APPROVER"]) ? await caseAuthority(db, actor.user.id, orgUnitId) : null;
  const [owner, event, latest, verification, assignments, transfers, audit, v2Workflow] = await Promise.all([
    db.orgUnit.findUniqueOrThrow({ where: { id: orgUnitId }, select: unit }),
    db.cameraEvent.findUniqueOrThrow({ where: { id: eventId }, select: { id: true, orgUnitId: true, status: true } }),
    db.verification.findFirst({ where: { eventId }, orderBy: { revision: "desc" }, select: { revision: true, result: true } }),
    db.verification.findMany({
      where: { eventId, revision: { lte: row.verificationRevision } },
      select: { revision: true, result: true, reason: true, createdAt: true, evidenceRevision: true, reviewer: { select: person } },
      orderBy: { revision: "desc" },
    }),
    db.caseAssignment.findMany({ where: { caseId: id }, orderBy: [{ assignedAt: "desc" }, { id: "desc" }],
      select: { id: true, duty: true, assignedAt: true, endedAt: true, reason: true,
        assignedTo: { select: person }, assignedBy: { select: person } } }),
    db.caseTransfer.findMany({ where: { caseId: id }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      select: { id: true, type: true, fromUnit: { select: unit }, toUnit: { select: unit },
        externalTargetLabelMock: true, reason: true, occurredAt: true, approvedBy: { select: person } } }),
    auditAvailable ? db.auditLog.findMany({ where: { entityType: "ViolationCase", entityId: id },
      orderBy: [{ newVersion: "desc" }, { id: "desc" }],
      select: { id: true, action: true, reason: true, requestId: true, occurredAt: true, oldVersion: true,
        newVersion: true, actor: { select: { displayNameMock: true } } } }) : [],
    getProjectProfile() === "v2" ? db.v2WorkflowCase.findUnique({
      where: { caseId: id },
      select: { staffId: true, staff: { select: { user: { select: { displayNameMock: true } } } } },
    }) : null,
  ]);
  const reviewerId = assigned(row, "APPROVER");
  const reviewerAuthority = reviewerId ? await caseAuthority(db, reviewerId, orgUnitId) : null;
  const correctRevision = event.status === "VERIFIED" && latest?.result === "VERIFIED" &&
    (row.status === "RETURNED_FOR_VERIFICATION" ? latest.revision > row.verificationRevision : latest.revision === row.verificationRevision);
  const submit = row.status !== "NEW" && row.status !== "RETURNED_FOR_VERIFICATION" ? "Hồ sơ chưa ở trạng thái có thể nộp." :
    !roleInUnit(actor, orgUnitId, ["PROCESSOR"]) || assigned(row, "PROCESSOR") !== actor.user.id ?
      "Cần là người được giao xử lý." :
    !authorityAllows(reviewerAuthority, "APPROVE_CASE") || !authorityAllows(reviewerAuthority, "RETURN_FOR_VERIFICATION") ?
      "Cần giao người duyệt có thẩm quyền mô phỏng." :
    !correctRevision ? "Cần kết luận xác minh hợp lệ cho hồ sơ." : null;
  const reviewBlock = row.status !== "PENDING_APPROVAL" ? "Hồ sơ chưa ở trạng thái chờ duyệt." :
    reviewerId !== actor.user.id ? "Cần là người được giao duyệt." : null;
  const approval = (action: "APPROVE_CASE" | "RETURN_FOR_VERIFICATION") =>
    reviewBlock ?? (authorityAllows(authority, action) ? null : "Cần thẩm quyền mô phỏng cho thao tác này.");
  const canAssign = assignable(row.status) && authorityAllows(authority, "ASSIGN_CASE");
  const noticeBlocksTransfer = row.status === "NOTIFICATION_PENDING" && Boolean(await activeNotice(db, id));
  const canTransfer = transferable(row.status) && !noticeBlocksTransfer;
  const internalIds = canTransfer && authorityAllows(authority, "INTERNAL_TRANSFER")
    ? (authority?.internalTargetUnitIds ?? []).filter((target) => target !== orgUnitId) : [];
  const externalTargets = canTransfer && authorityAllows(authority, "EXTERNAL_HANDOFF")
    ? authority?.externalTargets ?? [] : [];
  const destinations = internalIds.length ? await db.orgUnit.findMany({
    where: { id: { in: internalIds }, active: true }, select: unit, orderBy: { code: "asc" },
  }) : [];
  const [processors, approvers, internalTargets, recovery] = await Promise.all([
    canAssign ? peopleInUnit(db, orgUnitId, "PROCESSOR") : [],
    canAssign ? peopleInUnit(db, orgUnitId, "APPROVER") : [],
    Promise.all(destinations.map(async (destination) => ({
      ...destination, processors: await peopleInUnit(db, destination.id, "PROCESSOR"),
      approvers: await peopleInUnit(db, destination.id, "APPROVER"),
    }))),
    recoverable(row.status) && authorityAllows(authority, recoveryAction) ? processorRecoveryOptions(db, actor, row) : null,
  ]);
  const visibleEvent = await db.cameraEvent.findFirst({
    where: { id: eventId, orgUnit: orgScope(actor, eventReaders) }, select: { id: true },
  });
  const evidence = visibleEvent
    ? await db.evidenceFile.findMany({
      where: { eventId },
      orderBy: { revision: "desc" },
      select: { id: true, revision: true, mime: true, sizeBytes: true, capturedAt: true },
    })
    : [];
  // A concurrent transfer may change who can read data gathered for this response.
  const current = await requireCase(db, actor, id, caseReaders, { allowUnitRead: true });
  if (current.version !== row.version) throw staleCase();
  const v2 = getProjectProfile() === "v2";
  const v2ReadOnly = v2 && (!v2Workflow || v2Workflow.staffId !== actor.user.id);
  const readOnlyOwnerName = v2ReadOnly
    ? v2Workflow?.staff.user.displayNameMock
      ?? assignments.find((item) => item.duty === "PROCESSOR" && !item.endedAt)?.assignedTo.displayNameMock
      ?? assignments.find((item) => item.duty === "PROCESSOR")?.assignedTo.displayNameMock
      ?? null
    : null;
  const v2UnitReader = v2 && actor.user.orgUnit.id === orgUnitId && Boolean(roleInUnit(actor, orgUnitId, ["PROCESSOR", "APPROVER"]));
  const decisionDelivered = row.status === "AWAITING_COMPLIANCE" || row.status === "CLOSED_COMPLIED"
    ? Boolean(await db.demoDecisionDelivery.findFirst({
      where: { issuance: { decision: { caseId: id, status: "ISSUED" } } },
      select: { decisionId: true },
    }))
    : false;
  return {
    id: row.id, caseNumber: row.caseNumber, status: row.status, version: row.version, orgUnit: owner,
    originUnitName: row.originUnitName, plateObserved: row.plateObserved, vehicleTypeObserved: row.vehicleTypeObserved,
    occurredAt: row.occurredAt, openedAt: row.openedAt, locationText: row.locationText, violationName: row.violationName,
    verificationRevision: row.verificationRevision, eventLinkId: visibleEvent?.id ?? null, eventStatus: event.status,
    evidence, assignments, transfers, audit, auditAvailable, verification, v2ReadOnly, readOnlyOwnerName, decisionDelivered,
    noticeAvailable: auditAvailable,
    complianceAvailable: actor.user.orgUnit.id === orgUnitId &&
      (row.status === "AWAITING_COMPLIANCE" || row.status === "CLOSED_COMPLIED") &&
      (v2UnitReader || assignments.some((assignment) => assignment.assignedTo.id === actor.user.id &&
        (row.status === "CLOSED_COMPLIED" ? row.closedAt && assignment.endedAt?.getTime() === row.closedAt.getTime() : !assignment.endedAt) &&
        Boolean(roleInUnit(actor, orgUnitId, [assignment.duty])))),
    decisionDraftAvailable: actor.user.orgUnit.id === orgUnitId &&
      (v2UnitReader || (["PROCESSOR", "APPROVER"] as const).some((duty) =>
        assigned(row, duty) === actor.user.id && Boolean(roleInUnit(actor, orgUnitId, [duty])))),
    commands: {
      submit, approve: approval("APPROVE_CASE"), return: approval("RETURN_FOR_VERIFICATION"),
      assignmentBlock: canAssign ? null : "Cần trạng thái cho phép phân công và thẩm quyền mô phỏng trong đơn vị.",
      transferBlock: noticeBlocksTransfer ? activeNoticeTransferBlock : internalTargets.length || externalTargets.length ? null :
        "Cần trạng thái hợp lệ, thẩm quyền mô phỏng và đầu mối được cấu hình để chuyển hồ sơ.",
      processors, approvers, internalTargets, externalTargets,
      recovery: recovery && authorityAllows(await caseAuthority(db, actor.user.id, orgUnitId), recoveryAction) ? recovery : null,
    },
  };
}
