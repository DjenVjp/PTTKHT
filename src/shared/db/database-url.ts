import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { getProjectProfile, getProjectTarget } from "../project-profile";

export function loadLocalDatabaseEnvironment() {
  if (getProjectProfile() !== "v2" && existsSync(".env.local")) {
    loadEnvFile(".env.local");
  }
}

export function readProjectDatabaseUrl(
  value = process.env.DATABASE_URL,
  profile = getProjectProfile(),
): string | undefined {
  if (!value) {
    if (profile !== "project") throw new Error(`DATABASE_URL is required for the ${profile} profile.`);
    return undefined;
  }

  // Never propagate parsing errors that may contain the supplied URL.
  const { port, database, role } = getProjectTarget(profile);
  const url = URL.parse(value);
  const schema = url?.searchParams.getAll("schema");
  if (
    !url ||
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== String(port) ||
    url.pathname !== `/${database}` ||
    url.username !== role ||
    !url.password ||
    url.hash ||
    (url.search && (url.searchParams.size !== 1 || schema?.[0] !== "public"))
  ) {
    throw new Error(
      `DATABASE_URL must target ${role} at 127.0.0.1:${port}/${database} (public schema).`,
    );
  }

  return url.toString();
}
