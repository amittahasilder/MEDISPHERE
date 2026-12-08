import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { extractTrustedClientIp, isTrustedRequestOrigin } from "@/modules/auth";
import {
  AuthorizationError,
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

export function jsonNoStore(
  payload: unknown,
  statusCode: number,
  requestId: string,
): NextResponse {
  return NextResponse.json(payload, {
    status: statusCode,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "x-request-id": requestId,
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
