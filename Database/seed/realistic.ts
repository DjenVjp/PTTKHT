import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { RunAuthTransaction } from "../../src/modules/auth/repository";
import { createAuthService } from "../../src/modules/auth/service";
import { normalizePlate } from "../../src/modules/intake/contract";
import { readEvidence } from "../../src/modules/intake/evidence-storage";
import { citizenIdentity } from "../../src/modules/v2/account";
import { v2Connection } from "../../src/modules/v2/scope";
import { createProjectDatabase } from "../../src/shared/db/client";
import { getV2Target, v24Target } from "../../src/shared/project-profile";
import { citizens, fixtures, seedCatalog, staff } from "./realistic/catalog";
import { seedFixture } from "./realistic/workflow";

async function seed() {
  if (getV2Target() !== v24Target) throw new Error("Bộ dữ liệu Hà Nội cần đích PostgreSQL riêng.");
  const db = createProjectDatabase();
  const atomic: RunAuthTransaction = (work) => db.$transaction(work);
  const staffAuth = createAuthService(db, atomic);
  const citizenAuth = createAuthService(db, atomic, async (tx, account) =>
    Boolean(await tx.v2Citizen.findFirst({ where: citizenIdentity(account.id, account.orgUnit.id), select: { id: true } })));
  const sessions = new Map<string, () => Promise<unknown>>();
  async function session(username: string, password: string, auth: typeof staffAuth) {
    const login = await auth.login(username, password, undefined, randomUUID());
    if (login.kind !== "ok") throw new Error("Không mở được phiên mẫu cho " + username + " (" + login.kind + ").");
    sessions.set(username, () => auth.logout(login.token, randomUUID()));
    const actor = await auth.authenticate(login.token);
    if (!actor) throw new Error("Phiên mẫu đã hết hạn.");
    return actor;
  }
  try {
    if (!await v2Connection(db)) throw new Error("Seed không khớp kết nối PostgreSQL.");
    const [guard] = await db.$queryRaw<{ acceptedTarget: boolean; legacyQa: boolean }[]>`SELECT
      v2_workflow_target() AS "acceptedTarget", b2_demo_qa_target() AS "legacyQa"`;
    assert.deepEqual(guard, { acceptedTarget: true, legacyQa: false });
    const staffSecret = process.env.QLPN_V2_STAFF_PASSWORD;
    const citizenSecret = process.env.QLPN_V2_CITIZEN_PASSWORD;
    if (!staffSecret || !citizenSecret) throw new Error("Mở bộ dữ liệu bằng launcher.");
    await db.$transaction(async (lock) => {
      // Hold a database-scoped lock while domain commands commit on their own connections.
      await lock.$queryRaw`SELECT pg_advisory_xact_lock(4364)::text`;
      await seedCatalog((work) => db.$transaction(work, { timeout: 30_000 }), staffSecret, citizenSecret);
      const staffActors = new Map<number, Awaited<ReturnType<typeof session>>>();
      let citizenActor: Awaited<ReturnType<typeof session>> | undefined;
      let created = 0;
      for (const [index, fixture] of fixtures.entries()) {
        try {
          const seeded = await seedFixture(db, atomic, fixture, index, async () => {
            const index = fixture.staffIndex;
            const actor = staffActors.get(index) ?? await session(staff[index].username, staffSecret, staffAuth);
            staffActors.set(index, actor);
            return actor;
          }, async () => citizenActor ??= await session(citizens[0].username, citizenSecret, citizenAuth));
          created += Number(seeded);
        } catch (error) {
          throw new Error("Không hoàn thành " + fixture.key + ".", { cause: error });
        }
      }

      const cases = await db.violationCase.findMany({
        where: { event: { sourceEventKey: { in: fixtures.map(({ key }) => key) } } },
        include: {
          event: { include: { evidence: true, verifications: true } },
          v2Workflow: { include: { citizenLink: { include: { confirmation: true, citizen: true } } } },
          notices: { include: { attempts: true } },
          sanctionDecisions: { include: { demoIssuance: { include: { delivery: { include: { complianceRecords: { include: { review: true } } } } } } } },
        },
        orderBy: { occurredAt: "asc" },
      });
      assert.equal(cases.length, fixtures.length);
      const byKey = new Map(fixtures.map((fixture) => [fixture.key, fixture]));
      const counts: Record<string, number> = {};
      const plates = new Set<string>();
      for (const row of cases) {
        const fixture = byKey.get(row.event.sourceEventKey ?? "");
        assert.ok(fixture);
        assert.equal(row.plateNormalized, normalizePlate(fixture.plate));
        assert.equal(row.vehicleTypeObserved, fixture.vehicleType);
        assert.equal(+row.occurredAt, +fixture.occurredAt);
        assert.ok(row.event.detectedAt >= row.occurredAt && row.openedAt >= row.event.createdAt);
        assert.ok(row.event.verifications.some((entry) => entry.revision === row.verificationRevision && entry.createdAt <= row.openedAt));
        assert.ok(row.event.evidence.length > 0);
        for (const evidence of row.event.evidence) {
          assert.ok(evidence.capturedAt >= row.occurredAt && evidence.capturedAt <= row.event.detectedAt);
          await readEvidence(evidence);
        }
        assert.ok(await db.auditLog.findFirst({ where: { entityId: row.id, action: "CREATE_CASE" }, select: { id: true } }));
        const link = row.v2Workflow?.citizenLink;
        if (link) {
          assert.equal(link.citizen.reference, citizens[fixture.citizenIndex].reference);
          assert.ok(link.linkedAt >= link.confirmation.confirmedAt);
        }
        for (const notice of row.notices) {
          for (const attempt of notice.attempts) assert.ok(notice.issuedAt && attempt.attemptedAt >= notice.issuedAt);
        }
        for (const decision of row.sanctionDecisions) {
          const issuance = decision.demoIssuance;
          if (!issuance) continue;
          assert.ok(fixture.cameraCode === "V2-B0" && issuance.v2TemplateId && !issuance.ruleId);
          assert.ok(link && issuance.issuedAt >= link.confirmation.confirmedAt);
          if (!issuance.delivery) continue;
          assert.ok(issuance.delivery.receivedAt >= issuance.issuedAt);
          for (const payment of issuance.delivery.complianceRecords) {
            assert.ok(payment.paidAt >= issuance.delivery.receivedAt);
            assert.equal(payment.recordedById, link.citizen.userId);
            if (payment.review) assert.ok(payment.review.reviewedAt >= payment.paidAt);
            if (row.closedAt) assert.ok(payment.review && row.closedAt >= payment.review.reviewedAt);
          }
        }
        counts[row.status] = (counts[row.status] ?? 0) + 1;
        plates.add(row.plateNormalized);
      }
      assert.equal(await db.v2WorkflowStaff.count({ where: { user: { username: { in: staff.map(({ username }) => username) } } } }), staff.length);
      assert.equal(await db.v2Citizen.count({ where: { reference: { in: citizens.map(({ reference }) => reference) }, userId: { not: null } } }), citizens.length);
      assert.equal(await db.penaltyRule.count({ where: { reviewStatus: { not: "PENDING_REVIEW" } } }), 0);
      console.log(JSON.stringify({ cases: cases.length, people: citizens.length, officers: staff.length, plates: plates.size,
        linked: cases.filter((row) => row.v2Workflow?.citizenLink).length, issued: cases.flatMap((row) => row.sanctionDecisions).filter((item) => item.demoIssuance).length,
        earliest: cases[0]?.occurredAt, latest: cases.at(-1)?.occurredAt, created, reused: cases.length - created, statuses: counts }));
      for (const row of cases.filter((item) => item.sanctionDecisions.some((decision) => decision.demoIssuance))) {
        console.log(row.plateObserved + " · " + row.caseNumber + " · " + row.status);
      }
    }, { timeout: 180_000 });
  } finally {
    try {
      for (const logout of sessions.values()) await logout();
    } finally {
      await db.$disconnect();
    }
  }
}

seed().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
