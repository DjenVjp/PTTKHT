import { randomUUID } from "node:crypto";
import type { ObservedVehicleType, RoleCode } from "../../../.local/prisma-client/enums";
import { hashPassword } from "../../../src/modules/auth/password";
import type { RunAuthTransaction } from "../../../src/modules/auth/repository";
import { demoBasis } from "../../../src/modules/legal/demo-basis";

export const staff = [
  { username: "canbo1", name: "Nguyễn An Khôi" },
  { username: "canbo2", name: "Lê Thanh Vân" },
  { username: "canbo3", name: "Phạm Đức Huy" },
  { username: "canbo4", name: "Vũ Mai Phương" },
  { username: "canbo5", name: "Đỗ Minh Khang" },
];

const citizenProfiles: readonly { name: string; plate: string; vehicleType: ObservedVehicleType }[] = [
  { name: "Trần Linh Chi", plate: "30K-482.19", vehicleType: "CAR" },
  { name: "Nguyễn Trung Kiên", plate: "15G1-308.55", vehicleType: "MOTORCYCLE" },
  { name: "Phan Đức Thành", plate: "15A-629.04", vehicleType: "CAR" },
  { name: "Võ Thị Hạnh", plate: "15MĐ1-204.68", vehicleType: "OTHER" },
  { name: "Đặng Quốc Huy", plate: "29E-417.83", vehicleType: "CAR" },
  { name: "Hồ Phương Thảo", plate: "29B1-642.18", vehicleType: "MOTORCYCLE" },
  { name: "Lê Mạnh Hùng", plate: "34A-519.62", vehicleType: "CAR" },
  { name: "Bùi Thanh Tùng", plate: "36B4-785.12", vehicleType: "MOTORCYCLE" },
  { name: "Đinh Bảo Ngọc", plate: "51H-834.26", vehicleType: "CAR" },
  { name: "Vũ Thu Trang", plate: "30MĐ2-519.34", vehicleType: "OTHER" },
  { name: "Mai Hoàng Nam", plate: "43A-704.95", vehicleType: "CAR" },
  { name: "Trương Diệu My", plate: "59T2-419.67", vehicleType: "MOTORCYCLE" },
  { name: "Phạm Quang Dũng", plate: "37A-926.41", vehicleType: "CAR" },
  { name: "Cao Xuân Bách", plate: "99C1-537.82", vehicleType: "MOTORCYCLE" },
  { name: "Huỳnh Mỹ Duyên", plate: "15H-265.79", vehicleType: "CAR" },
  { name: "Hoàng Hữu Phúc", plate: "34B3-618.49", vehicleType: "MOTORCYCLE" },
  { name: "Tạ Hải Yến", plate: "15MĐ3-376.15", vehicleType: "OTHER" },
  { name: "Nghiêm Đình Sơn", plate: "99A-458.73", vehicleType: "CAR" },
  { name: "Ngô Thùy Dương", plate: "43D1-829.40", vehicleType: "MOTORCYCLE" },
  { name: "Lý Nhật Minh", plate: "36A-693.28", vehicleType: "CAR" },
];

export const citizens = citizenProfiles.map(({ name }, index) => {
  const ordinal2 = String(index + 1).padStart(2, "0");
  const ordinal3 = String(index + 1).padStart(3, "0");
  return {
    name,
    username: index === 0 ? "demo.nguoidan.v2" : "demo.nguoidan." + ordinal2,
    reference: "ND-HN-" + ordinal3,
  };
});

const roles: RoleCode[] = ["INTAKE", "VERIFIER", "PROCESSOR", "APPROVER"];

const extraSites = [
  { code: "HN-CHUONGDUONG", name: "Cầu Chương Dương", location: "Đường dẫn cầu Chương Dương hướng trung tâm, quận Hoàn Kiếm, TP. Hà Nội" },
  { code: "HN-NGUYENTRAI", name: "Ngã tư Nguyễn Trãi – Khuất Duy Tiến", location: "Ngã tư đường Nguyễn Trãi – Khuất Duy Tiến, quận Thanh Xuân, TP. Hà Nội" },
  { code: "HN-GIAIPHONG", name: "Đường Giải Phóng – nút giao Pháp Vân", location: "Đường Giải Phóng, đoạn nút giao Pháp Vân, quận Hoàng Mai, TP. Hà Nội" },
  { code: "HN-PHAMVANDONG", name: "Đường Phạm Văn Đồng", location: "Đường Phạm Văn Đồng hướng cầu Thăng Long, quận Bắc Từ Liêm, TP. Hà Nội" },
  { code: "HN-VOVANKIET", name: "Đại lộ Võ Văn Kiệt – cầu Nhật Tân", location: "Đường dẫn cầu Nhật Tân hướng nội thành, quận Tây Hồ, TP. Hà Nội" },
] as const;

const b0SiteLocation = "Nút giao đường Trần Duy Hưng – Khuất Duy Tiến, quận Cầu Giấy, TP. Hà Nội";

const extraViolations = [
  { code: "HN-CAR-SPEED", name: "Điều khiển xe ô tô chạy quá tốc độ quy định từ 10 km/h đến 20 km/h" },
  { code: "HN-CAR-LANE", name: "Điều khiển xe ô tô đi không đúng phần đường, làn đường quy định" },
  { code: "HN-CAR-PARK", name: "Dừng xe, đỗ xe ô tô tại nơi có biển cấm dừng xe và đỗ xe" },
  { code: "HN-CAR-BELT", name: "Không thắt dây đai an toàn khi điều khiển xe ô tô đang chạy trên đường" },
  { code: "HN-MOTO-HELMET", name: "Không đội mũ bảo hiểm cho người đi mô tô, xe máy khi tham gia giao thông" },
  { code: "HN-MOTO-WRONG", name: "Đi ngược chiều của đường một chiều" },
  { code: "HN-MOTO-SPEED", name: "Điều khiển xe mô tô, xe gắn máy chạy quá tốc độ quy định" },
  { code: "HN-EBIKE-HELMET", name: "Không đội mũ bảo hiểm khi điều khiển xe máy điện tham gia giao thông" },
  { code: "HN-EBIKE-SPEED", name: "Điều khiển xe máy điện chạy quá tốc độ quy định" },
] as const;

const carViolationCodes = [
  "V2-OTHER",
  "HN-CAR-SPEED",
  "HN-CAR-LANE",
  "HN-CAR-PARK",
  "HN-CAR-BELT",
] as const;

const twoWheelViolationCodes = [
  "HN-MOTO-HELMET",
  "V2-OTHER",
  "HN-MOTO-WRONG",
  "HN-MOTO-SPEED",
] as const;

const electricViolationCodes = [
  "HN-EBIKE-HELMET",
  "V2-OTHER",
  "HN-MOTO-WRONG",
  "HN-EBIKE-SPEED",
] as const;

const stages = ["NEW", "PENDING_APPROVAL", "RETURNED_FOR_VERIFICATION", "NOTIFICATION_PENDING", "AWAITING_CONTACT"] as const;

type Fixture = {
  key: string;
  staffIndex: number;
  citizenIndex: number;
  typeCode: string;
  cameraCode: string;
  location: string;
  plate: string;
  vehicleType: ObservedVehicleType;
  occurredAt: Date;
  stage: typeof stages[number] | "UNDER_RESOLUTION" | "AWAITING_COMPLIANCE" | "CLOSED_COMPLIED";
};

export const fixtures: Fixture[] = Array.from({ length: 50 }, (_, index) => {
  const owner = index % citizenProfiles.length;
  const profile = citizenProfiles[owner];
  const site = extraSites[(index * 7 + Math.floor(index / 5)) % extraSites.length];
  const typePool = profile.vehicleType === "CAR"
    ? carViolationCodes
    : profile.vehicleType === "OTHER"
      ? electricViolationCodes
      : twoWheelViolationCodes;
  const minutes = 6 * 60 + (index * 149) % (16 * 60);
  const stage = index < 24
    ? "UNDER_RESOLUTION"
    : owner === 0 || index < 32
      ? "AWAITING_CONTACT"
      : stages[index % stages.length];
  return {
    key: "HN-2026-" + String(index + 1).padStart(3, "0"),
    staffIndex: (index + Math.floor(index / 5)) % staff.length,
    citizenIndex: owner,
    typeCode: typePool[(owner + Math.floor(index / citizenProfiles.length)) % typePool.length],
    cameraCode: site.code,
    location: site.location,
    plate: profile.plate,
    vehicleType: profile.vehicleType,
    occurredAt: new Date(Date.UTC(2026, 8, 14 + Math.floor(index * 1.48), 0, minutes - 7 * 60)),
    stage,
  };
});

for (const { key, plate, citizenIndex, stage } of [
  { key: "HN-2026-051", plate: "15A-846.29", citizenIndex: 2, stage: "AWAITING_COMPLIANCE" },
  { key: "HN-2026-052", plate: "30G-591.47", citizenIndex: 0, stage: "CLOSED_COMPLIED" },
] as const) {
  fixtures.push({
    key,
    staffIndex: 0,
    citizenIndex,
    typeCode: demoBasis.violationCode,
    cameraCode: "V2-B0",
    location: b0SiteLocation,
    plate,
    vehicleType: "CAR",
    occurredAt: new Date(demoBasis.occurredAt),
    stage,
  });
}

export type { Fixture };

export async function seedCatalog(atomic: RunAuthTransaction, staffSecret: string, citizenSecret: string) {
  return atomic(async (db) => {
    const unit = await db.orgUnit.findUniqueOrThrow({ where: { code: "UNIT_V2_SIM" } });
    if (!unit.contactPhoneMock) {
      await db.orgUnit.update({
        where: { id: unit.id },
        data: {
          addressMock: "Số 86 Lý Thường Kiệt, phường Cửa Nam, quận Hoàn Kiếm, TP. Hà Nội",
          contactPhoneMock: "024.3942.4451",
        },
      });
    }
    const approver = await db.roleAssignment.findFirstOrThrow({
      where: { orgUnitId: unit.id, roleCode: "APPROVER", user: { username: staff[0].username } },
      select: { authorityProfileId: true },
    });
    if (!approver.authorityProfileId) throw new Error("Thiếu quyền duyệt của đơn vị Hà Nội.");
    for (const account of staff.slice(1)) {
      if (await db.user.findUnique({ where: { username: account.username } })) continue;
      const user = await db.user.create({ data: {
        orgUnitId: unit.id, username: account.username, displayNameMock: account.name, passwordHash: await hashPassword(staffSecret),
      } });
      await db.roleAssignment.createMany({ data: roles.map((roleCode) => ({ userId: user.id, orgUnitId: unit.id,
        roleCode, authorityProfileId: roleCode === "APPROVER" ? approver.authorityProfileId : null })) });
      await db.v2WorkflowStaff.create({ data: { userId: user.id, orgUnitId: unit.id } });
      await db.auditLog.create({ data: { orgUnitId: unit.id, action: "SEED_DEMO_STAFF", entityType: "User", entityId: user.id,
        requestId: randomUUID(), afterJson: { roles } } });
    }
    for (const account of citizens.slice(1)) {
      if (await db.v2Citizen.findUnique({ where: { reference: account.reference } })) continue;
      const user = await db.user.create({ data: {
        orgUnitId: unit.id, username: account.username, displayNameMock: account.name, passwordHash: await hashPassword(citizenSecret),
      } });
      const citizen = await db.v2Citizen.create({ data: { id: randomUUID(), orgUnitId: unit.id, userId: user.id,
        reference: account.reference, displayNameMock: account.name } });
      await db.auditLog.create({ data: { orgUnitId: unit.id, action: "SEED_DEMO_CITIZEN", entityType: "V2Citizen", entityId: citizen.id,
        requestId: randomUUID(), afterJson: { userId: user.id } } });
    }
    for (const site of extraSites) {
      if (await db.cameraSource.findUnique({ where: { code: site.code } })) continue;
      await db.cameraSource.create({ data: { orgUnitId: unit.id, code: site.code, label: "Camera " + site.name, locationMock: site.location } });
    }
    for (const violation of extraViolations) {
      if (await db.violationType.findUnique({ where: { code: violation.code } })) continue;
      await db.violationType.create({ data: { ...violation, category: "Giao thông đường bộ" } });
    }
  });
}
