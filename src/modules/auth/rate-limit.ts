import { createHash } from "node:crypto";
import type { Prisma } from "../../../.local/prisma-client/client";

const windowSeconds = 10 * 60;
const globalLimit = 60;
const usernameLimit = 5;

async function reserve(db: Prisma.TransactionClient, key: string, limit: number) {
  const rows = await db.$queryRaw<{ attempts: number }[]>`
    INSERT INTO auth_login_windows AS bucket ("key", attempts, window_ends_at)
    VALUES (${key}, 1, statement_timestamp() + ${windowSeconds} * interval '1 second')
    ON CONFLICT ("key") DO UPDATE SET
      attempts = CASE WHEN bucket.window_ends_at <= statement_timestamp() THEN 1 ELSE bucket.attempts + 1 END,
      window_ends_at = CASE WHEN bucket.window_ends_at <= statement_timestamp()
                            THEN EXCLUDED.window_ends_at ELSE bucket.window_ends_at END
    WHERE bucket.window_ends_at <= statement_timestamp() OR bucket.attempts < ${limit}
    RETURNING attempts
  `;
  if (rows.length) return 0;
  const [blocked] = await db.$queryRaw<{ seconds: number }[]>`
    SELECT greatest(1, ceil(extract(epoch FROM (window_ends_at - statement_timestamp()))))::int AS seconds
    FROM auth_login_windows WHERE "key" = ${key}
  `;
  return blocked?.seconds ?? 1;
}

export const reserveCitizenRegistration = (db: Prisma.TransactionClient) => reserve(db, "v2:registration", 12);

export async function reserveCitizenLookup(db: Prisma.TransactionClient, clientKey: string) {
  const globalWait = await reserve(db, "v2:lookup", 400);
  if (globalWait) return globalWait;
  await db.$executeRaw`DELETE FROM auth_login_windows WHERE window_ends_at < statement_timestamp() - interval '1 day'`;
  const key = "v2:lookup:client:" + createHash("sha256").update(clientKey).digest("hex");
  return reserve(db, key, 40);
}

export async function reserveLoginAttempt(db: Prisma.TransactionClient, username: string) {
  const globalWait = await reserve(db, "global", globalLimit);
  if (globalWait) return globalWait;
  // Only a bounded number of account keys can be created in each global window.
  await db.$executeRaw`DELETE FROM auth_login_windows WHERE window_ends_at < statement_timestamp() - interval '1 day'`;
  const key = "account:" + createHash("sha256").update(username).digest("hex");
  return reserve(db, key, usernameLimit);
}
