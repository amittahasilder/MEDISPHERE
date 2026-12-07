import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  getAuth,
  isTrustedRequestOrigin,
  PASSWORD_MAX_LENGTH,
} from "@/modules/auth";
import {
  requireMfa,
  requireRecentAuthentication,
  requireVerifiedActiveActor,
} from "@/platform/authz/server";
import {
  AuthorizationError,
  toPublicErrorResponse,
  ValidationError,
} from "@/platform/errors";

export const dynamic = "force-dynamic";

const rotateBackupCodesSchema = z
  .object({
    password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .strict();

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const actor = await requireVerifiedActiveActor(request.headers);
    requireRecentAuthentication(actor);
    requireMfa(actor);

    const rawBody = (await request.json().catch(() => null)) as unknown;
    const parsed = rotateBackupCodesSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        "Current password is required to rotate recovery codes.",
      );
    }

    const auth = getAuth();
    const result = await auth.api.generateBackupCodes({
      body: { password: parsed.data.password },
      headers: request.headers,
    });

    return NextResponse.json(
      {
        backupCodes: result.backupCodes,
        requestId,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "x-request-id": requestId,
        },
      },
    );
  } catch (error) {
    const { statusCode, body } = toPublicErrorResponse(error, requestId);
    return NextResponse.json(body, {
      status: statusCode,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "x-request-id": requestId,
      },
    });
  }
}
