import { createHash, randomBytes } from "node:crypto";

export const sessionCookie = process.env.QLPN_PROFILE === "v2"
  ? (process.env.QLPN_V2_DATASET === "realistic" ? "qlpn_v24_session" : "qlpn_v2_session")
  : "qlpn_session";
export const sessionSeconds = 8 * 60 * 60;

export function newSessionToken() {
  return randomBytes(32).toString("base64url");
}

export function digestSessionToken(token: string | undefined) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
  return createHash("sha256").update(token).digest("hex");
}
