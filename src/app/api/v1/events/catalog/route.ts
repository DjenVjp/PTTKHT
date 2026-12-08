import type { NextRequest } from "next/server";
import { intakeHandlers } from "@/modules/intake/http";

export const GET = (request: NextRequest) => intakeHandlers.catalog(request);
