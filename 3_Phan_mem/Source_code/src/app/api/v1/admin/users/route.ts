import { authHandlers } from "@/modules/auth/http";
import { adminHandlers } from "@/modules/admin/http";

export const GET = authHandlers.adminUsers;
export const POST = adminHandlers.createAccount;
