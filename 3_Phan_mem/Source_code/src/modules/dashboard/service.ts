import type { AuthDb } from "../auth/repository";
import { closedCaseStatuses } from "../cases/contract";
import { summarizeCases } from "../cases/queries";
import { awaitingVerificationStatuses } from "../intake/contract";
import { assertAnyRole, eventReaders, missing, orgScope, summarizeEvents, type IntakeActor } from "../intake/repository";
import type { DashboardFilter } from "./contract";

function totals<Status extends string>(groups: { status: Status; _count: { _all: number } }[]) {
  const byStatus = groups.map(({ status, _count }) => ({ status, count: _count._all }));
  return { total: byStatus.reduce((total, row) => total + row.count, 0), byStatus };
}

function countStatuses<Status extends string>(rows: { status: Status; count: number }[], statuses: Status[]) {
  return rows.reduce((count, row) => statuses.includes(row.status) ? count + row.count : count, 0);
}

export async function dashboardSummary(db: AuthDb, actor: IntakeActor, filter: DashboardFilter) {
  assertAnyRole(actor, eventReaders);
  const units = await db.orgUnit.findMany({
    where: orgScope(actor, eventReaders), select: { id: true, name: true }, orderBy: { code: "asc" },
  });
  if (filter.orgUnitId && !units.some((unit) => unit.id === filter.orgUnitId)) throw missing();

  const [eventGroups, caseGroups] = await Promise.all([
    summarizeEvents(db, actor, filter), summarizeCases(db, actor, filter),
  ]);
  const events = totals(eventGroups);
  const cases = totals(caseGroups);
  return {
    units, events, cases,
    kpis: {
      awaitingVerification: countStatuses(events.byStatus, awaitingVerificationStatuses),
      pendingApproval: countStatuses(cases.byStatus, ["PENDING_APPROVAL"]),
      underResolution: countStatuses(cases.byStatus, ["UNDER_RESOLUTION"]),
      closed: countStatuses(cases.byStatus, closedCaseStatuses),
    },
  };
}

export type DashboardSummary = Awaited<ReturnType<typeof dashboardSummary>>;
