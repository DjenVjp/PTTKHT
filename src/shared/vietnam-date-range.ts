import { z } from "zod";

export const vietnamDateFields = {
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
};

type DateFilters = { from?: string; to?: string };

export const orderedDates = ({ from, to }: DateFilters) => !from || !to || from <= to;

export function vietnamDateRange({ from, to }: DateFilters) {
  const midnight = (day: string) => Date.parse(day + "T00:00:00+07:00");
  return {
    gte: from ? new Date(midnight(from)) : undefined,
    lt: to ? new Date(midnight(to) + 86_400_000) : undefined,
  };
}
