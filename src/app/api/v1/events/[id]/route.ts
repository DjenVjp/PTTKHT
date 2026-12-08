import type { NextRequest } from "next/server";
import { intakeHandlers, type IntakeRouteContext } from "@/modules/intake/http";

export const GET = (request: NextRequest, context: IntakeRouteContext) => intakeHandlers.detail(request, context);
export const PATCH = (request: NextRequest, context: IntakeRouteContext) => intakeHandlers.edit(request, context);
