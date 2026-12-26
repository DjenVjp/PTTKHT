import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { mutationOrigin } from "@/modules/auth/request";
import { sessionCookie } from "@/modules/auth/session-token";
import { IntakeError } from "@/modules/intake/errors";
import { json, readJson } from "@/modules/intake/http";
import { demoLookupInput, withDemoLookupSession } from "@/modules/publications/demo-lookup";
import { reserveDemoLookup } from "@/modules/publications/demo-lookup-rate";

export async function POST(request: NextRequest) {
  const requestId = randomUUID();
  function errorResponse(code: string, message: string, status: number) {
    return json({ error: { code, message, requestId } }, status);
  }
  try {
    const result = await withDemoLookupSession(request.headers.get("host"), request.cookies.get(sessionCookie)?.value,
      async (lookup, userId) => {
        if (!mutationOrigin(request)) throw new IntakeError("CSRF_REJECTED", "Yêu cầu đến từ nguồn không được phép.");
        const retryAfter = reserveDemoLookup(userId);
        if (retryAfter) {
          const response = errorResponse("RATE_LIMITED", "Bạn đã tra cứu quá nhiều lần. Vui lòng thử lại sau.", 429);
          response.headers.set("Retry-After", String(retryAfter));
          return response;
        }
        const input = demoLookupInput.safeParse(await readJson(request));
        if (!input.success) throw new IntakeError("INVALID_INPUT", "Nhập biển số mô phỏng gồm DEMO và sáu chữ số, rồi chọn loại phương tiện.");
        return json({ data: await lookup(input.data) });
      });
    if (result.kind === "unavailable") return errorResponse("NOT_FOUND", "Tra cứu mô phỏng chưa khả dụng.", 404);
    if (result.kind === "unauthenticated") return errorResponse("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.", 401);
    return result.data;
  } catch (error) {
    if (error instanceof IntakeError) return errorResponse(error.code, error.message, error.status);
    console.error("Demo lookup request failed", { requestId, code: "INTERNAL_ERROR" });
    return errorResponse("INTERNAL_ERROR", "Không thể tra cứu lúc này. Vui lòng thử lại.", 500);
  }
}
