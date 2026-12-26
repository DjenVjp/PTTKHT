import { NextResponse, type NextRequest } from "next/server";

const v2ExcludedApi = [
  /^\/(?:admin|audit-logs|legal|demo|publications|publication-editions)(?:\/|$)/,
  /^\/cases\/[^/]+\/(?:assignments|transfers|publications|publication-editions)(?:\/|$)/,
];

export function proxy(request: NextRequest) {
  if (process.env.QLPN_PROFILE !== "v2") return NextResponse.next();
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/v1/")) {
    if (v2ExcludedApi.some((pattern) => pattern.test(path.slice("/api/v1".length)))) {
      return NextResponse.json({ error: { code: "NOT_FOUND", message: "Tính năng này nằm ngoài luồng xử lý hiện tại." } },
        { status: 404, headers: { "Cache-Control": "private, no-store" } });
    }
  } else {
    return NextResponse.redirect(new URL("/quan-ly", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/v1/:path*", "/quan-ly/quan-tri/:path*", "/quan-ly/danh-muc-phap-ly/:path*", "/demo/:path*"],
};
