import { getProjectDatabase } from "../../shared/db/client";
import { createAuthService } from "./service";

export function getAuthService() {
  const db = getProjectDatabase();
  return createAuthService(db, (work) => db.$transaction(work));
}
