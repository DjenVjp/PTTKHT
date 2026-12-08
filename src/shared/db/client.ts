import { PrismaClient } from "../../../.local/prisma-client/client";
import { getProjectProfile } from "../project-profile";
import { readProjectDatabaseUrl } from "./database-url";
import { SerialPrismaPg } from "./serial-prisma-pg";

export function createProjectDatabase() {
  const connectionString = readProjectDatabaseUrl();
  if (!connectionString) {
    throw new Error("Configure DATABASE_URL in .env.local using scripts/set-db-url.ps1.");
  }

  const adapter = new SerialPrismaPg(
    { connectionString, options: "-c timezone=UTC -c search_path=public", connectionTimeoutMillis: 5_000 },
    { schema: "public" },
  );
  return new PrismaClient({ adapter });
}

const globalDatabase = globalThis as typeof globalThis & {
  qlpnProjectDatabase?: ReturnType<typeof createProjectDatabase>;
};

export function getProjectDatabase() {
  getProjectProfile();
  return globalDatabase.qlpnProjectDatabase ??= createProjectDatabase();
}
