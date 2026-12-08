import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { viewAccount } from "./repository";
import { mutationOrigin, readCredentials, uuidPattern } from "./request";
import { getAuthService } from "./runtime";
import type { AuthService } from "./service";
import { sessionCookie, sessionSeconds } from "./session-token";

const messages = {
  INVALID_INPUT: [400, "Thông tin gửi lên không hợp lệ."],
  UNAUTHENTICATED: [401, "Phiên đăng nhập không hợp lệ hoặc đã hết hạn."],
  INVALID_CREDENTIALS: [401, "Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản không khả dụng."],
  FORBIDDEN: [403, "Bạn không có quyền thực hiện thao tác này."],
  CSRF_REJECTED: [403, "Yêu cầu đến từ nguồn không được phép."],
  NOT_FOUND: [404, "Không tìm thấy dữ liệu trong phạm vi được phép."],
  RATE_LIMITED: [429, "Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau."],
  INTERNAL_ERROR: [500, "Hệ thống đang gặp lỗi. Vui lòng thử lại sau."],
} as const;

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function error(code: keyof typeof messages, requestId: string) {
  const [status, message] = messages[code];
  return json({ error: { code, message, requestId } }, status);
}

function setSession(response: NextResponse, cookie: string, origin: URL, value: string, maxAge: number) {
  response.cookies.set(cookie, value, {
    httpOnly: true, sameSite: "lax", secure: origin.protocol === "https:", path: "/", maxAge,
  });
}

export function createAuthHandlers(service: () => AuthService, cookie = sessionCookie) {
  function handle(action: (request: NextRequest, requestId: string) => Promise<NextResponse>) {
    return async (request: NextRequest) => {
      const requestId = randomUUID();
      try {
        return await action(request, requestId);
      } catch {
        console.error("Auth request failed", { requestId, code: "INTERNAL_ERROR" });
        return error("INTERNAL_ERROR", requestId);
      }
    };
  }

  const token = (request: NextRequest) => request.cookies.get(cookie)?.value;
  return {
    login: handle(async (request, requestId) => {
      const origin = mutationOrigin(request);
      if (!origin) return error("CSRF_REJECTED", requestId);
      const input = await readCredentials(request);
      if (!input) return error("INVALID_INPUT", requestId);
      const outcome = await service().login(input.username, input.password, token(request), requestId);
      if (outcome.kind === "invalid") return error("INVALID_CREDENTIALS", requestId);
      if (outcome.kind === "limited") {
        const response = error("RATE_LIMITED", requestId);
        response.headers.set("Retry-After", String(outcome.retryAfter));
        return response;
      }
      const response = json({ data: outcome.account });
      setSession(response, cookie, origin, outcome.token, sessionSeconds);
      return response;
    }),
    logout: handle(async (request, requestId) => {
      const origin = mutationOrigin(request);
      if (!origin) return error("CSRF_REJECTED", requestId);
      const revoked = await service().logout(token(request), requestId);
      const response = revoked ? json({ data: { signedOut: true } }) : error("UNAUTHENTICATED", requestId);
      setSession(response, cookie, origin, "", 0);
      return response;
    }),
    me: handle(async (request, requestId) => {
      const session = await service().authenticate(token(request));
      if (!session) return error("UNAUTHENTICATED", requestId);
      return json({ data: viewAccount(session.user) });
    }),
    adminUsers: handle(async (request, requestId) => {
      const auth = service();
      const session = await auth.authenticate(token(request));
      if (!session) return error("UNAUTHENTICATED", requestId);
      const { searchParams } = request.nextUrl;
      const unitId = (searchParams.get("orgUnitId") ?? session.user.orgUnit.id).toLowerCase();
      const cursor = searchParams.get("cursor")?.toLowerCase();
      const limitText = searchParams.get("limit") ?? "20";
      const limit = Number(limitText);
      if (!uuidPattern.test(unitId) || (cursor !== undefined && !uuidPattern.test(cursor)) ||
          !/^[0-9]{1,3}$/.test(limitText) || limit < 1 || limit > 100) {
        return error("INVALID_INPUT", requestId);
      }
      const outcome = await auth.adminUsers(session, unitId, cursor, limit, requestId);
      if (outcome.kind === "ok") return json(outcome.result);
      return error(outcome.kind === "forbidden" ? "FORBIDDEN" : "NOT_FOUND", requestId);
    }),
  };
}

export const authHandlers = createAuthHandlers(getAuthService);
