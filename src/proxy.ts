import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/lib/redirects";

const REQUEST_ID_HEADER = "x-request-id";

/**
 * Next.js 16 network boundary (`proxy.ts`, Node.js runtime).
 *
 * Responsibilities:
 * - Attach/propagate a correlation request ID for structured logs and error envelopes.
 * - Enforce `Cache-Control: no-store` on `/api/*` and `/account/*` routes.
 * - Perform a fast coarse session-cookie presence redirect for `/account/*` UI routes.
 *
 * Security Invariant:
 * `proxy.ts` is NEVER the sole authentication or authorization boundary.
 * Every `/account/*` Server Component and every protected Route Handler independently
 * validates the live database session, revocation status, account suspension status,
 * email verification, and MFA requirements.
 */
function isProtectedUiPath(pathname: string): boolean {
  return (
    pathname === "/account" ||
    pathname.startsWith("/account/") ||
    pathname === "/organization" ||
    pathname.startsWith("/organization/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/patient" ||
    pathname.startsWith("/patient/") ||
    pathname === "/kids" ||
    pathname.startsWith("/kids/") ||
    pathname === "/adult" ||
    pathname.startsWith("/adult/") ||
    pathname === "/senior" ||
    pathname.startsWith("/senior/")
  );
}

export function proxy(request: NextRequest): NextResponse {
  const incomingRequestId = request.headers.get(REQUEST_ID_HEADER)?.trim();
  const requestId =
    incomingRequestId && incomingRequestId.length <= 128
      ? incomingRequestId
      : crypto.randomUUID();

  const pathname = request.nextUrl.pathname;

  if (isProtectedUiPath(pathname)) {
    const sessionCookie = getSessionCookie(request);
    if (!sessionCookie) {
      const loginUrl = new URL("/login", request.url);
      const safeNext = sanitizeRedirectPath(
        `${pathname}${request.nextUrl.search}`,
        "/patient/dashboard",
      );
      loginUrl.searchParams.set("next", safeNext);
      const redirectResponse = NextResponse.redirect(loginUrl);
      redirectResponse.headers.set(REQUEST_ID_HEADER, requestId);
      redirectResponse.headers.set(
        "Cache-Control",
        "private, no-store, max-age=0",
      );
      return redirectResponse;
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set(REQUEST_ID_HEADER, requestId);

  if (pathname.startsWith("/api/") || isProtectedUiPath(pathname)) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
  ],
};
