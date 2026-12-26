import { createPublicKey, verify } from "node:crypto";
import { open } from "node:fs/promises";
import { isAbsolute, parse } from "node:path";
import { Prisma } from "../../../.local/prisma-client/client";
import type { AuthDb } from "../auth/repository";
import { uuidPattern } from "../auth/request";

export const lifecycleQaTarget = {
  host: "127.0.0.1", port: 55441, database: "quanlyphatnguoi_legal_lifecycle_qa", webRole: "qlpn_lifecycle_web",
} as const;

export function lifecycleActivationMessage(deploymentId: string) {
  const { host, port, database, webRole } = lifecycleQaTarget;
  return Buffer.from(`qlpn-legal-review-lifecycle-qa:v1:${host}:${port}:${database}:${webRole}:public:${deploymentId}`);
}

async function readActivation(path: string) {
  try {
    const file = await open(path, "r");
    try {
      const metadata = await file.stat();
      if (!metadata.isFile() || metadata.size > 768) return null;
      const buffer = Buffer.alloc(769);
      const { bytesRead } = await file.read(buffer);
      if (bytesRead > 768) return null;
      const data: unknown = JSON.parse(buffer.toString("utf8", 0, bytesRead));
      if (!data || typeof data !== "object" || Object.keys(data).length !== 2 ||
          !("deploymentId" in data) || typeof data.deploymentId !== "string" || !uuidPattern.test(data.deploymentId) ||
          !("signature" in data) || typeof data.signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(data.signature)) return null;
      return { deploymentId: data.deploymentId, signature: Buffer.from(data.signature, "base64") };
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

function verifyActivation(deploymentId: string, signature: Buffer, activationKey: string) {
  try {
    const key = createPublicKey({ key: Buffer.from(activationKey, "base64"), format: "der", type: "spki" });
    return key.asymmetricKeyType === "ed25519" && verify(null, lifecycleActivationMessage(deploymentId), key, signature);
  } catch {
    return false;
  }
}

export async function lifecycleAuthorization(db: AuthDb, binding: {
  userId: string; unitId: string; grantId: string; approverId: string;
}) {
  const path = process.env.QLPN_LEGAL_LIFECYCLE_ACTIVATION_FILE;
  if (!path || !isAbsolute(path) || (process.platform === "win32" && !/^[a-z]:[\\/]$/i.test(parse(path).root))) {
    return null;
  }

  // Preflight before accessing the proof or QA tables. The lookup repeats the
  // same predicate because a non-transactional caller can use another connection.
  const { host, port, database, webRole } = lifecycleQaTarget;
  const expectedConnection = Prisma.sql`
    host(inet_server_addr()) = ${host} AND inet_server_port() = ${port}::int
      AND current_database()::text = ${database} AND current_schema() = 'public'
      AND current_user::text = ${webRole} AND session_user::text = ${webRole}
  `;
  const [target] = await db.$queryRaw<{ eligible: boolean | null }[]>`
    SELECT (${expectedConnection}) AS eligible
  `;
  if (target?.eligible !== true) return null;

  const activation = await readActivation(path);
  if (!activation) return null;

  const { userId, unitId, grantId, approverId } = binding;
  const [authorization] = await db.$queryRaw<{ id: string; activationKey: string }[]>`
    SELECT a.id, d.activation_key AS "activationKey"
    FROM public.legal_review_authorizations a JOIN public.legal_review_deployment d USING (deployment_id)
    WHERE (${expectedConnection}) AND d.singleton AND d.deployment_id = ${activation.deploymentId}::uuid AND a.ended_at IS NULL
      AND a.user_id = ${userId}::uuid AND a.org_unit_id = ${unitId}::uuid
      AND a.grant_id = ${grantId}::uuid AND a.approver_id = ${approverId}::uuid
  `;
  return authorization && verifyActivation(activation.deploymentId, activation.signature, authorization.activationKey)
    ? authorization.id : null;
}
