import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import type { RoleCode } from "../../.local/prisma-client/enums";
import { createProjectDatabase } from "../../src/shared/db/client";
import { loadLocalDatabaseEnvironment } from "../../src/shared/db/database-url";

const unitA = "817157ba-fffc-4d6b-8c73-000000000001";
const unitB = "817157ba-fffc-4d6b-8c73-000000000002";

const units = [
  { id: unitA, code: "UNIT_DEMO_A", name: "Đơn vị mô phỏng A" },
  { id: unitB, code: "UNIT_DEMO_B", name: "Đơn vị mô phỏng B" },
];

const users: { id: string; username: string; displayNameMock: string; orgUnitId: string; roleCode: RoleCode }[] = [
  { id: "817157ba-fffc-4d6b-8c73-000000000011", username: "demo.intake.a", displayNameMock: "Mô phỏng tiếp nhận A", orgUnitId: unitA, roleCode: "INTAKE" },
  { id: "817157ba-fffc-4d6b-8c73-000000000012", username: "demo.verifier.a", displayNameMock: "Mô phỏng xác minh A", orgUnitId: unitA, roleCode: "VERIFIER" },
  { id: "817157ba-fffc-4d6b-8c73-000000000013", username: "demo.processor.a", displayNameMock: "Mô phỏng xử lý A", orgUnitId: unitA, roleCode: "PROCESSOR" },
  { id: "817157ba-fffc-4d6b-8c73-000000000014", username: "demo.approver.a", displayNameMock: "Mô phỏng phê duyệt A", orgUnitId: unitA, roleCode: "APPROVER" },
  { id: "817157ba-fffc-4d6b-8c73-000000000015", username: "demo.admin.a", displayNameMock: "Mô phỏng quản trị A", orgUnitId: unitA, roleCode: "ADMIN" },
  { id: "817157ba-fffc-4d6b-8c73-000000000016", username: "demo.processor.b", displayNameMock: "Mô phỏng xử lý B", orgUnitId: unitB, roleCode: "PROCESSOR" },
];

function makePasswordHash() {
  const password = process.env.DEMO_ACCOUNT_PASSWORD || randomBytes(32).toString("base64url");
  const salt = randomBytes(16);
  const N = 32768;
  const r = 8;
  const p = 3;
  const hash = scryptSync(password, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return ["scrypt", N, r, p, salt.toString("hex"), hash.toString("hex")].join("$");
}

async function seed() {
  loadLocalDatabaseEnvironment();
  const db = createProjectDatabase();

  try {
    const existingUsers = await db.user.findMany({
      where: { id: { in: users.map(({ id }) => id) } },
      select: { id: true },
    });
    const existingIds = new Set(existingUsers.map(({ id }) => id));
    const pendingUsers = users
      .filter(({ id }) => !existingIds.has(id))
      .map(({ id, username, displayNameMock, orgUnitId }) => ({
        id, username, displayNameMock, orgUnitId, passwordHash: makePasswordHash(),
      }));

    const added = await db.$transaction(async (tx) => {
      const createdUnits = await tx.orgUnit.createManyAndReturn({
        data: units,
        skipDuplicates: true,
        select: { id: true, code: true, version: true },
      });
      const storedUnits = await tx.orgUnit.findMany({
        where: { code: { in: units.map(({ code }) => code) } },
        select: { id: true, code: true },
      });
      if (!units.every(({ id, code }) => storedUnits.some((unit) => unit.id === id && unit.code === code))) {
        throw new Error("Mã đơn vị seed đã được sử dụng bởi bản ghi khác.");
      }

      const createdUsers = pendingUsers.length === 0
        ? []
        : await tx.user.createManyAndReturn({
            data: pendingUsers,
            skipDuplicates: true,
            select: { id: true, username: true, orgUnitId: true, version: true },
          });
      const storedUsers = await tx.user.findMany({
        where: { username: { in: users.map(({ username }) => username) } },
        select: { id: true, username: true },
      });
      if (!users.every(({ id, username }) => storedUsers.some((user) => user.id === id && user.username === username))) {
        throw new Error("Tên tài khoản seed đã được sử dụng bởi bản ghi khác.");
      }

      const createdUserIds = new Set(createdUsers.map(({ id }) => id));
      const assignments = createdUsers.length === 0
        ? []
        : await tx.roleAssignment.createManyAndReturn({
            data: users.filter(({ id }) => createdUserIds.has(id))
              .map(({ id, orgUnitId, roleCode }) => ({ userId: id, orgUnitId, roleCode })),
            select: { id: true, userId: true, orgUnitId: true, roleCode: true, version: true },
          });

      const requestId = randomUUID();
      const audit = { action: "SEED_FOUNDATION", reason: "Khởi tạo dữ liệu mô phỏng học thuật", requestId };
      const auditEntries = [
        ...createdUnits.map(({ id, code, version }) => ({
          ...audit, entityType: "OrgUnit", entityId: id, orgUnitId: id,
          afterJson: { code }, newVersion: version,
        })),
        ...createdUsers.map(({ id, username, orgUnitId, version }) => ({
          ...audit, entityType: "User", entityId: id, orgUnitId,
          afterJson: { username }, newVersion: version,
        })),
        ...assignments.map(({ id, userId, orgUnitId, roleCode, version }) => ({
          ...audit, entityType: "RoleAssignment", entityId: id, orgUnitId,
          afterJson: { userId, roleCode }, newVersion: version,
        })),
      ];
      if (auditEntries.length > 0) {
        await tx.auditLog.createMany({ data: auditEntries });
      }

      return {
        units: createdUnits.length,
        users: createdUsers.length,
        roles: assignments.length,
        audit: auditEntries.length,
      };
    });

    console.log("MÔ PHỎNG HỌC THUẬT — số bản ghi mới:", added);
  } finally {
    await db.$disconnect();
  }
}

seed().catch((error: unknown) => {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  const safeCode = typeof code === "string" && /^P\d{4}$/.test(code) ? ` (${code})` : "";
  console.error(`Seed thất bại${safeCode}. Kiểm tra cấu hình cục bộ, migration và khóa fixture.`);
  process.exitCode = 1;
});
