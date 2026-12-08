import type { AuthDb } from "../auth/repository";
import { uuidPattern } from "../auth/request";

const qaTarget = {
  host: "127.0.0.1",
  port: 55440,
  database: "quanlyphatnguoi_uc12_legal_qa",
  role: "qlpn_uc12_legal_qa",
} as const;
const qaSchema = "^(public|uc12_legal_test_[0-9a-f]{32})$";

export async function reviewFixtureAllowed(db: AuthDb, grantId: string, approverId: string) {
  if (process.env.QLPN_UC12_LEGAL_QA !== "1") return false;
  const url = URL.parse(process.env.DATABASE_URL ?? "");
  const { host, port, database, role } = qaTarget;
  if (!url || url.protocol !== "postgresql:" || url.hostname !== host || url.port !== String(port) ||
      url.pathname !== "/" + database || url.username !== role || !url.password ||
      url.search !== "?schema=public" || url.hash) return false;

  if (!reviewBindingMatches(process.env.QLPN_LEGAL_REVIEW_BINDINGS, grantId, approverId)) return false;

  // The QA switch and URL are configuration. Check the database actually used
  // by this request too, including when a process reuses an existing pool.
  const [target] = await db.$queryRaw<{ isolated: boolean | null }[]>`
    SELECT host(inet_server_addr()) = ${host} AND inet_server_port() = ${port}::int
      AND current_database()::text = ${database} AND current_user::text = ${role} AND session_user::text = ${role}
      AND current_schema()::text ~ ${qaSchema} AS isolated
  `;
  return target?.isolated === true;
}

export function reviewBindingMatches(config: string | undefined, grantId: string, approverId: string) {
  const bindings = config?.split(",").map((value) => value.trim()) ?? [];
  return bindings.every((binding) => {
    const ids = binding.split(":");
    return ids.length === 2 && ids.every((id) => uuidPattern.test(id));
  }) && bindings.includes(`${grantId}:${approverId}`);
}
