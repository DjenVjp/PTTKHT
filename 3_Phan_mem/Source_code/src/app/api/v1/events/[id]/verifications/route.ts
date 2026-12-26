import type { NextRequest } from "next/server";
import { intakeHandlers, type IntakeRouteContext } from "@/modules/intake/http";

export const POST = (request: NextRequest, context: IntakeRouteContext) => intakeHandlers.submit(request, context);
