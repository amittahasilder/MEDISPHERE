import {
  getResolvedTrustedOrigins,
  getServerEnv,
  type ServerEnv,
} from "@/platform/config/env";

export { sanitizeRedirectPath } from "@/lib/redirects";

/**
 * Validates `Origin` / `Referer` headers on state-changing HTTP requests
 * against the server's explicit trusted origins list.
 */
export function isTrustedRequestOrigin(
  headers: Headers,
  env: ServerEnv = getServerEnv(),
): boolean {
  const trusted = new Set(getResolvedTrustedOrigins(env));
  const originHeader = headers.get("origin")?.trim();

  if (originHeader) {
    try {
      const origin = new URL(originHeader).origin;
      return trusted.has(origin);
    } catch {
      return false;
    }
  }

  const refererHeader = headers.get("referer")?.trim();
  if (refererHeader) {
    try {
      const origin = new URL(refererHeader).origin;
      return trusted.has(origin);
    } catch {
      return false;
    }
  }

  // Missing Origin and Referer on browser Fetch/XHR state-changing routes:
  // allow only when sec-fetch-site explicitly indicates same-origin or none (non-browser/direct server tests)
  const fetchSite = headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }

  return true;
}
