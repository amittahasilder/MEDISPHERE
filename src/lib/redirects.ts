const ALLOWED_REDIRECT_PREFIXES: readonly string[] = Object.freeze([
  "/",
  "/account",
  "/organization",
  "/admin",
  "/login",
  "/register",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
]);

/**
 * Enforces a strict relative same-origin redirect allowlist to prevent open redirects.
 * Safe for use in both client components, Server Components, and `src/proxy.ts`.
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = "/account",
): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 512 ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed) ||
    trimmed.startsWith("/api/") ||
    trimmed === "/api"
  ) {
    return fallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, "https://medisphere.internal");
  } catch {
    return fallback;
  }

  if (parsed.origin !== "https://medisphere.internal") {
    return fallback;
  }

  const normalizedPath = parsed.pathname;
  const isAllowed = ALLOWED_REDIRECT_PREFIXES.some(
    (prefix) =>
      normalizedPath === prefix ||
      (prefix !== "/" && normalizedPath.startsWith(`${prefix}/`)),
  );

  if (!isAllowed) {
    return fallback;
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
