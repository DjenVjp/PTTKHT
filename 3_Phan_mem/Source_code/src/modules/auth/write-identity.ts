import { IntakeError } from "../intake/errors";
import { isLiveSession, type AuthDb } from "./repository";

// Lock after the business record. Account and grant writers lock this same user
// before revoking authorization, and never acquire business record locks.
export async function lockWriteIdentity(db: AuthDb, sessionId: string, userId: string, unitId?: string) {
  await db.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR SHARE`;
  if (unitId) await db.$queryRaw`SELECT id FROM org_units WHERE id = ${unitId}::uuid FOR SHARE`;
  await db.$queryRaw`SELECT id FROM sessions WHERE id = ${sessionId}::uuid AND user_id = ${userId}::uuid FOR SHARE`;
  if (!await isLiveSession(db, sessionId, userId, new Date())) {
    throw new IntakeError("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
  }
}
