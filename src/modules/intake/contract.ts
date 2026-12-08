import { z } from "zod";
import { CameraEventStatus, ObservedVehicleType, VerificationResult } from "../../../.local/prisma-client/enums";
import { orderedDates, vietnamDateFields } from "../../shared/vietnam-date-range";
import { normalizeVietnamPlate, validateVietnamPlate, VIETNAM_PLATE_INPUT_REGEX } from "../../shared/vietnam-plate";

export const awaitingVerificationStatuses = [CameraEventStatus.RECEIVED, CameraEventStatus.REOPENED_FOR_VERIFICATION];

export const evidenceMimes = { "image/png": "png", "image/jpeg": "jpg" } as const;
export const maxImageBytes = 5 * 1024 * 1024;
export const maxImagePixels = 16_000_000;
export const idSchema = z.uuid();
export const timestampSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const text = z.string().trim().min(1).max(500);
const fields = {
  cameraSourceId: idSchema,
  sourceEventKey: z.string().trim().min(1).max(120).optional(),
  plateObserved: z.string().max(24).regex(VIETNAM_PLATE_INPUT_REGEX)
    .refine((value) => /^[A-Z0-9]{3,12}$/.test(normalizeVietnamPlate(value))),
  vehicleTypeObserved: z.enum(ObservedVehicleType),
  occurredAt: timestampSchema,
  detectedAt: timestampSchema,
  locationText: z.string().trim().min(3).max(240),
  metadata: z.strictObject({ missingEvidenceReason: text }).optional(),
};

export const eventInput = z.strictObject(fields)
  .refine(({ occurredAt, detectedAt }) => occurredAt <= detectedAt, "Thời điểm phát hiện phải sau hoặc bằng thời điểm xảy ra.")
  .superRefine(({ plateObserved, vehicleTypeObserved }, ctx) => {
    const check = validateVietnamPlate(plateObserved, vehicleTypeObserved, { allowLegacySim: true });
    if (!check.valid) {
      ctx.addIssue({ code: "custom", path: ["plateObserved"], message: check.reason });
    }
  });
export const versionInput = z.strictObject({ expectedVersion: z.int().min(1).max(2147483646) });
export const patchInput = versionInput.extend({ changes: eventInput.optional() });
export const reasonInput = versionInput.extend({ reason: text });
export const flagInput = reasonInput.extend({ duplicateOfEventId: idSchema });
export const verifyInput = reasonInput.extend({
  result: z.enum(VerificationResult),
  violationTypeId: idSchema.optional(),
  duplicateOfEventId: idSchema.optional(),
  duplicateResolutionReason: text.optional(),
});
export const uploadInput = versionInput.extend({ capturedAt: timestampSchema });
export const filterInput = z.strictObject({
  status: z.enum(CameraEventStatus).optional(),
  statusGroup: z.literal("awaiting_verification").optional(),
  orgUnitId: idSchema.optional(),
  ...vietnamDateFields,
  cameraSourceId: idSchema.optional(),
  q: z.string().trim().max(120).optional(),
  cursor: idSchema.optional(),
  limit: z.coerce.number<string>().int().min(1).max(100).default(20),
  includeTotal: z.literal("1").optional(),
}).refine(orderedDates).refine(({ status, statusGroup }) => !status || !statusGroup);

export type EventInput = z.output<typeof eventInput>;
export type EventFilters = z.output<typeof filterInput>;
export type ReviewInput = z.output<typeof verifyInput>;

export function normalizePlate(plate: string) {
  return normalizeVietnamPlate(plate);
}

export function normalizeLocation(location: string) {
  return location.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}
