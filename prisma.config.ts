import { defineConfig } from "prisma/config";
import { loadLocalDatabaseEnvironment, readProjectDatabaseUrl } from "./src/shared/db/database-url";

loadLocalDatabaseEnvironment();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed/index.ts",
  },
  datasource: {
    url: readProjectDatabaseUrl(),
  },
});
