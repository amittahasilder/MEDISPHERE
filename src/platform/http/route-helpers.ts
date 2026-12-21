import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { extractTrustedClientIp, isTrustedRequestOrigin } from "@/modules/auth";
import {
  AuthorizationError,
  RateLimitError,
  ValidationError,
  toPublicErrorResponse,
} from "@/platform/errors";

export function getRequestMetadata(request: NextRequest): {
  readonly requestId: string;
  readonly clientIp: string;
  readonly userAgent: string | null;
} {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const clientIp = extractTrustedClientIp(request.headers);
  const userAgent = request.headers.get("user-agent")?.slice(0, 512) ?? null;
  return { requestId, clientIp, userAgent };
}

export function assertTrustedMutationOrigin(request: NextRequest): void {
  if (!isTrustedRequestOrigin(request.headers)) {
    throw new AuthorizationError("Untrusted request origin rejected.");
  }
}

export async function readJsonBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON.");
  }
}

export function serializeJsonSafe<T>(value: T): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeJsonSafe(item));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = serializeJsonSafe(v);
      }
    }
    return out;
  }
  return value;
}

export function jsonNoStore(
  payload: unknown,
  statusCode: number,
  requestId: string,
): NextResponse {
  return NextResponse.json(serializeJsonSafe(payload), {
    status: statusCode,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "x-request-id": requestId,
    },
  });
}

export function jsonPrivateNoStore(
  payload: unknown,
  statusCode: number,
  requestId: string,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(serializeJsonSafe(payload), {
    status: statusCode,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      Vary: "Cookie, Authorization",
      "x-request-id": requestId,
      ...(extraHeaders ?? {}),
    },
  });
}

export function handleRouteError(
  error: unknown,
  requestId: string,
): NextResponse {
  const { statusCode, body } = toPublicErrorResponse(error, requestId);
  return jsonNoStore(body, statusCode, requestId);
}

export function handlePrivateRouteError(
  error: unknown,
  requestId: string,
): NextResponse {
  const { statusCode, body } = toPublicErrorResponse(error, requestId);
  const extraHeaders: Record<string, string> = {};
  if (error instanceof RateLimitError) {
    extraHeaders["Retry-After"] = String(error.retryAfterSeconds);
  }
  return jsonPrivateNoStore(body, statusCode, requestId, extraHeaders);
}

export function parsePaginationParams(
  searchParams: URLSearchParams,
  options?: { readonly defaultLimit?: number; readonly maxLimit?: number },
): { readonly limit: number; readonly offset: number } {
  const maxLimit = options?.maxLimit ?? 50;
  const defaultLimit = options?.defaultLimit ?? 20;
  const rawLimit = searchParams.get("limit");
  const rawOffset = searchParams.get("offset");

  let limit = defaultLimit;
  if (rawLimit !== null && rawLimit.trim() !== "") {
    const parsed = Number.parseInt(rawLimit, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      throw new ValidationError("limit must be a positive integer.");
    }
    limit = Math.min(parsed, maxLimit);
  }

  let offset = 0;
  if (rawOffset !== null && rawOffset.trim() !== "") {
    const parsed = Number.parseInt(rawOffset, 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_000) {
      throw new ValidationError("offset must be an integer between 0 and 10000.");
    }
    offset = parsed;
  }

  return { limit, offset };
}
