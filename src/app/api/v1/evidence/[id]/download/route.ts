import type { NextRequest } from "next/server";
import { intakeHandlers, type IntakeRouteContext } from "@/modules/intake/http";

export const GET = (request: NextRequest, context: IntakeRouteContext) => intakeHandlers.download(request, context);
