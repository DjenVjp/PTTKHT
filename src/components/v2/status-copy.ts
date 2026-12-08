import type { ObservedVehicleType } from "../../../.local/prisma-client/enums";
import { VIETNAM_VEHICLE_LABELS } from "../../shared/vietnam-plate";

export const vehicleNames = VIETNAM_VEHICLE_LABELS satisfies Record<ObservedVehicleType, string>;

export const citizenPaymentStates = {
  RECORDED: "Chờ xác nhận nộp phạt",
  VERIFIED: "Đã xác nhận nộp phạt",
  REJECTED: "Giao dịch bị từ chối",
} as const;
