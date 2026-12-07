import { NextResponse, type NextRequest } from "next/server";
import { nowIsoUtc } from "@/lib/time";
import { getServerEnv } from "@/platform/config/env";
import { probeDatabaseReadiness } from "@/platform/db/prisma";
import { toPublicErrorResponse } from "@/platform/errors";
import { getSafetyFlagSnapshot } from "@/platform/feature-flags";
import { getLogger, sanitizeForLog } from "@/platform/logging";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const logger = getLogger("api.health");

  try {
    const env = getServerEnv();
    const database = await probeDatabaseReadiness();
    const safetyControls = getSafetyFlagSnapshot(env);

    const payload = {
      status: "ok" as const,
      liveness: "available" as const,
      readiness: database.ready ? ("ready" as const) : ("not_ready" as const),
      service: "medisphere" as const,
      environment: env.APP_ENV,
      timezone: env.APP_TIMEZONE,
      currency: env.APP_DEFAULT_CURRENCY,
      timestamp: nowIsoUtc(),
      requestId,
      checks: {
        application: {
          status: "available" as const,
        },
        database: {
          status: database.status,
          configured: database.configured,
          ready: database.ready,
          adapter: database.adapter,
          targetEngine: database.targetEngine,
          ...(database.latencyMs !== undefined
            ? { latencyMs: database.latencyMs }
            : {}),
        },
      },
      safetyControls,
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "x-request-id": requestId,
      },
    });
  } catch (error) {
    logger.error(
      {
        requestId,
        err: sanitizeForLog(error),
      },
      "Health check failed during environment or readiness evaluation",
    );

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
