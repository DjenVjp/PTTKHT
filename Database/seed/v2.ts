import { randomUUID } from "node:crypto";
import type { RoleCode } from "../../.local/prisma-client/enums";
import { hashPassword } from "../../src/modules/auth/password";
import { demoBasis } from "../../src/modules/legal/demo-basis";
import { v2Connection } from "../../src/modules/v2/scope";
import { getV2Target, v24Target } from "../../src/shared/project-profile";
import { createProjectDatabase } from "../../src/shared/db/client";

async function seed() {
  const db = createProjectDatabase();
  try {
    if (!await v2Connection(db)) throw new Error("Seed V2 sai đích PostgreSQL.");
    const realistic = getV2Target() === v24Target;
    const password = process.env.QLPN_V2_STAFF_PASSWORD;
    const minStaffPasswordLength = realistic ? 6 : 12;
    if (!password || password.length < minStaffPasswordLength) throw new Error("Thiếu mật khẩu fixture V2.");
    const citizenPassword = process.env.QLPN_V2_CITIZEN_PASSWORD;
    if (!citizenPassword || citizenPassword.length < 12) throw new Error("Thiếu mật khẩu người dân mẫu V2.");
    const [passwordHash, citizenHash] = await Promise.all([hashPassword(password), hashPassword(citizenPassword)]);
    const unitId = "3a5c6800-0000-4000-8000-000000000001";
    const userId = "3a5c6800-0000-4000-8000-000000000002";
    const templateId = "3a5c6800-0000-4000-8000-000000000003";
    const authorityId = "3a5c6800-0000-4000-8000-000000000004";
    const title = realistic ? "Ô tô chạy quá tốc độ quy định (68/60 km/h)" : "Ô tô chạy quá tốc độ · gói mô phỏng B0";
    const firstCitizenRef = realistic ? "ND-HN-001" : "DEMO-V2-NGUOI-001";
    const roles: RoleCode[] = ["INTAKE", "VERIFIER", "PROCESSOR", "APPROVER"];
    await db.$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<{ locked: string }[]>`SELECT pg_advisory_xact_lock(4360)::text AS locked`;
      if (!lock) throw new Error("Không khóa được fixture V2.");
      if (await tx.v2WorkflowStaff.findUnique({ where: { userId } })) return;

      await tx.orgUnit.create({
        data: {
          id: unitId,
          code: "UNIT_V2_SIM",
          name: realistic ? "Phòng CSGT - Công an TP. Hà Nội" : "Đơn vị phạt nguội mô phỏng V2",
          addressMock: realistic ? "Số 86 Lý Thường Kiệt, phường Cửa Nam, quận Hoàn Kiếm, TP. Hà Nội" : undefined,
          contactPhoneMock: realistic ? "024.3942.4451" : undefined,
        },
      });
      await tx.authorityProfile.create({ data: {
        id: authorityId, name: "Thẩm quyền xử lý học thuật V2", effectiveFrom: new Date("2026-01-01T00:00:00Z"),
        sourceNote: "Chỉ dùng cho hồ sơ của cán bộ phụ trách trong đơn vị mô phỏng V2.",
        permittedActions: ["APPROVE_CASE", "RETURN_FOR_VERIFICATION", "APPROVE_NOTICE", "RETURN_NOTICE", "ISSUE_DECISION"],
        scopeConditions: { orgUnitIds: [unitId] },
      } });
      await tx.user.create({ data: {
        id: userId, orgUnitId: unitId, username: realistic ? "canbo1" : "demo.canbo", displayNameMock: realistic ? "Nguyễn An Khôi" : "Cán bộ mô phỏng V2", passwordHash,
      } });
      await tx.roleAssignment.createMany({ data: roles.map((roleCode) => ({ userId, orgUnitId: unitId, roleCode,
        authorityProfileId: roleCode === "APPROVER" ? authorityId : undefined })) });
      await tx.v2WorkflowStaff.create({ data: { userId, orgUnitId: unitId } });
      await tx.cameraSource.create({
        data: {
          orgUnitId: unitId,
          code: "V2-B0",
          label: realistic ? "Camera nút giao Trần Duy Hưng – Khuất Duy Tiến" : "Camera giả lập V2 B0",
          locationMock: realistic ? "Nút giao đường Trần Duy Hưng – Khuất Duy Tiến, quận Cầu Giấy, TP. Hà Nội" : "Đoạn đường mô phỏng số 2",
        },
      });
      await tx.violationType.create({
        data: {
          code: demoBasis.violationCode,
          name: realistic ? "Điều khiển xe chạy quá tốc độ quy định (68/60 km/h)" : "Ô tô chạy 68 km/h trên đoạn giới hạn 60 km/h (B0)",
          category: realistic ? "Giao thông đường bộ" : "Mô phỏng",
        },
      });
      await tx.violationType.create({
        data: {
          code: "V2-OTHER",
          name: realistic ? "Không chấp hành hiệu lệnh của đèn tín hiệu giao thông" : "Hành vi giả lập khác",
          category: realistic ? "Giao thông đường bộ" : "Mô phỏng",
        },
      });
      await tx.v2DecisionTemplate.create({ data: {
        id: templateId, orgUnitId: unitId, revision: 1, title, basis: { ...demoBasis, sources: [...demoBasis.sources], title },
      } });
      await tx.v2Citizen.create({ data: { id: "3a5c6800-0000-4000-8000-000000000005",
        orgUnitId: unitId, reference: firstCitizenRef, displayNameMock: realistic ? "Trần Linh Chi" : "Người lái mẫu V2" } });
      await tx.auditLog.create({ data: {
        orgUnitId: unitId, entityType: "V2WorkflowStaff", entityId: userId, action: "SEED_V2_ACADEMIC",
        requestId: randomUUID(), afterJson: { roles, authorityId, templateId, basisProfile: demoBasis.profile },
      } });
    });
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(4360)::text AS locked`;
      const citizen = await tx.v2Citizen.findUniqueOrThrow({ where: { reference: firstCitizenRef } });
      if (citizen.userId) return;
      const user = await tx.user.create({ data: { username: "demo.nguoidan.v2",
        displayNameMock: citizen.displayNameMock, orgUnitId: citizen.orgUnitId, passwordHash: citizenHash },
        select: { id: true } });
      await tx.v2Citizen.update({ where: { id: citizen.id }, data: { userId: user.id } });
      await tx.auditLog.create({ data: { orgUnitId: citizen.orgUnitId, entityType: "V2Citizen", entityId: citizen.id,
        action: "SEED_V2_CITIZEN_ACCOUNT", requestId: randomUUID(), afterJson: { userId: user.id } } });
    });
    console.log("PASS fixture V2 tổng hợp");
  } finally {
    await db.$disconnect();
  }
}

seed().catch((error: unknown) => {
  console.error("Seed V2 thất bại", error);
  process.exitCode = 1;
});
