import { z } from "zod";
import { orderedDates, vietnamDateFields } from "../../shared/vietnam-date-range";
import { caseIdInput } from "../cases/contract";

export const dashboardFilter = z.strictObject({
  orgUnitId: caseIdInput.optional(),
  ...vietnamDateFields,
}).refine(orderedDates);

export type DashboardFilter = z.output<typeof dashboardFilter>;
