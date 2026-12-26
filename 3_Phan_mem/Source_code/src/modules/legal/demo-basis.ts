import type { AuthDb } from "../auth/repository";
import { uuidPattern } from "../auth/request";
import { finalDemoConnection } from "../../shared/db/qa-target";
import { finalDemoTarget, getProjectProfile } from "../../shared/project-profile";

export const demoBasis = {
  profile: "B0-CAR-SPEED-20261012",
  status: "ACCEPTED_FOR_DEMO",
  occurredAt: "2026-10-12T02:00:00.000Z",
  vehicleType: "CAR",
  violationCode: "DEMO-B2-SPEED",
  measuredSpeed: 68,
  speedLimit: 60,
  subject: "ADULT_DRIVER",
  violationCount: 1,
  circumstances: "NONE",
  eligibleFrom: "2026-08-15T00:00:00+07:00",
  documentCode: "168/2024/NĐ-CP",
  citation: "Điểm a khoản 3 Điều 6",
  sourceUrl: "https://xaydungchinhsach.chinhphu.vn/toan-van-nghi-dinh-168-2024-nd-cp-quy-dinh-xu-phat-vi-pham-hanh-chinh-ve-trat-tu-atgt-duong-bo-119241231164556785.htm",
  sources: ["NĐ 238/2026/NĐ-CP — mốc áp dụng và chuyển tiếp", "Khoản 4 Điều 23 Luật XLVPHC — mức giữa khung",
    "Điều 68 và 73 Luật XLVPHC — mốc nhận quyết định trong tình huống B0"],
  minFine: 800_000,
  maxFine: 1_000_000,
  obligation: "FINE_ONLY",
  complianceDays: 10,
} as const;

export const demoTarget = { host: "127.0.0.1", port: "55447", database: "quanlyphatnguoi_uc08_b2_qa", role: "qlpn_uc08_b2_qa" };

export async function demoQaEnabled(db: AuthDb) {
  if (process.env.QLPN_UC08_B2_QA !== "1") return false;
  const url = URL.parse(process.env.DATABASE_URL ?? "");
  const finalDemo = getProjectProfile() === "final-demo";
  const { host, port, database, role } = finalDemo ? finalDemoTarget : demoTarget;
  if (!url || url.protocol !== "postgresql:" || url.hostname !== host || url.port !== String(port) ||
    url.pathname !== `/${database}` || url.username !== role || !url.password || url.search !== "?schema=public" || url.hash) return false;
  if (finalDemo && !await finalDemoConnection(db)) return false;
  const [target] = await db.$queryRaw<{ isolated: boolean }[]>`SELECT b2_demo_qa_target() AS isolated`;
  return target?.isolated === true;
}

export function demoCaseIds() {
  const ids = process.env.QLPN_UC08_B2_CASES?.split(",") ?? [];
  return ids.every((id) => uuidPattern.test(id)) ? ids : [];
}

export function demoCaseBound(caseId: string) {
  return demoCaseIds().includes(caseId);
}

export async function matchesDemoCase(db: AuthDb, row: {
  id: string; orgUnitId: string; eventId: string; occurredAt: Date; vehicleTypeObserved: string; sourceType: string; violationTypeId: string;
}) {
  if (!demoCaseBound(row.id) || row.sourceType !== "SIMULATED" || row.vehicleTypeObserved !== demoBasis.vehicleType ||
    row.occurredAt.toISOString() !== demoBasis.occurredAt || row.occurredAt < new Date(demoBasis.eligibleFrom)) return false;
  const [event, violation] = await Promise.all([
    db.cameraEvent.findFirst({ where: { id: row.eventId, orgUnitId: row.orgUnitId, sourceType: "SIMULATED" }, select: { id: true } }),
    db.violationType.findFirst({ where: { id: row.violationTypeId, code: demoBasis.violationCode }, select: { id: true } }),
  ]);
  return Boolean(event && violation);
}
