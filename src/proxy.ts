import { NextResponse, type NextRequest } from "next/server";

const REQUEST_ID_HEADER = "x-request-id";

/**
 * Next.js 16 network boundary (`proxy.ts`, Node.js runtime).
 *
 * Responsibilities:
 * - Attach/propagate a correlation request ID for structured logs and error envelopes.
 * - Enforce `Cache-Control: no-store` on API routes by default.
 *
 * Security Invariant:
 * `proxy.ts` is NEVER the sole authentication or authorization boundary.
 * Every Route Handler, Server Action, and domain service must independently
 * enforce authentication, RBAC/ReBAC, and tenant isolation.
 */
export function proxy(request: NextRequest): NextResponse {
  const incomingRequestId = request.headers.get(REQUEST_ID_HEADER)?.trim();
  const requestId =
    incomingRequestId && incomingRequestId.length <= 128
      ? incomingRequestId
      : crypto.randomUUID();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set(REQUEST_ID_HEADER, requestId);

  if (request.nextUrl.pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
  ],
};
