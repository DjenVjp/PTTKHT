import { z } from "zod";
import { usernamePattern } from "../auth/request";
import { idSchema, versionInput } from "../intake/contract";

export const managedRoles = ["INTAKE", "VERIFIER", "PROCESSOR"] as const;
export type ManagedRole = typeof managedRoles[number];

const displayName = z.string().trim().min(1).max(120);
const unitQuery = { orgUnitId: idSchema.optional() };
export const unitInput = z.strictObject(unitQuery);
export const auditPageInput = z.strictObject({
  ...unitQuery, cursor: idSchema.optional(),
  limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.int().min(1).max(100)).default(20),
});
export const createAccountInput = z.strictObject({
  ...unitQuery, displayName,
  username: z.string().trim().toLowerCase().regex(usernamePattern).startsWith("demo.").min(6),
  password: z.string().min(12).max(128).refine((value) => Buffer.byteLength(value, "utf8") <= 512),
});

export const changeAccountInput = z.discriminatedUnion("action", [
  versionInput.extend({ action: z.literal("RENAME"), displayName }),
  versionInput.extend({ action: z.literal("LOCK") }),
  versionInput.extend({ action: z.literal("UNLOCK") }),
  versionInput.extend({ action: z.literal("GRANT_ROLE"), role: z.enum(managedRoles) }),
  versionInput.extend({ action: z.literal("REVOKE_ROLE"), role: z.enum(managedRoles) }),
]);
export const changeUnitInput = versionInput.extend({
  name: displayName,
  address: z.string().trim().min(1).max(240).nullable(),
  phone: z.string().trim().regex(/^[+0-9][0-9(). -]{2,29}$/).nullable(),
});

export type CreateAccount = z.infer<typeof createAccountInput>;
export type ChangeAccount = z.infer<typeof changeAccountInput>;
export type ChangeUnit = z.infer<typeof changeUnitInput>;
export type AuditPage = z.infer<typeof auditPageInput>;
