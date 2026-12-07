import { NextResponse, type NextRequest } from "next/server";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { toPublicErrorResponse } from "@/platform/errors";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const prisma = getPrismaClient();
    const now = new Date();

    const rows = await prisma.session.findMany({
      where: {
        userId: actor.userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        updatedAt: true,
        expiresAt: true,
        mfaVerifiedAt: true,
      },
    });

    // Never return raw session tokens
    const sessions = rows.map((row) => ({
      id: row.id,
      isCurrent: row.id === actor.sessionId,
      ipAddress: row.ipAddress ?? "Unknown",
      userAgent: row.userAgent ?? "Unknown device",
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      mfaVerified: row.mfaVerifiedAt !== null,
    }));

    return NextResponse.json(
      { sessions, requestId },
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
