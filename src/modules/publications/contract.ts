import { z } from "zod";
import { versionInput } from "../intake/contract";

export const draftInput = versionInput.extend({ includeVehicleType: z.boolean() });
export const historyPageInput = z.coerce.number().int().min(1).max(100_000).default(1);
export const publicationGateMessage = "Chính sách công khai chưa được xác minh. Hồ sơ công khai chỉ dùng để rà soát nội bộ.";
