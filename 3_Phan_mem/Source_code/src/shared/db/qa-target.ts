import type { AuthDb } from "../../modules/auth/repository";
import { finalDemoTarget } from "../project-profile";
import { readProjectDatabaseUrl } from "./database-url";

export async function matchesQaConnection(db: AuthDb,
  { host, port, database, role, cluster }: { host: string; port: number; database: string; role: string; cluster: string }) {
  const [target] = await db.$queryRaw<{ isolated: boolean | null }[]>`
    SELECT host(inet_server_addr()) = ${host} AND inet_server_port() = ${port}::int
      AND current_database()::text = ${database} AND current_user::text = ${role} AND session_user::text = ${role}
      AND current_schema() = 'public' AND current_setting('cluster_name') = ${cluster} AS isolated
  `;
  return target?.isolated === true;
}

export async function finalDemoConnection(db: AuthDb) {
  if (process.env.AUTH_ORIGIN !== "http://" + finalDemoTarget.authority) return false;
  try {
    readProjectDatabaseUrl(process.env.DATABASE_URL, "final-demo");
  } catch {
    return false;
  }
  return matchesQaConnection(db, finalDemoTarget);
}
