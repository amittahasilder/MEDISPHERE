import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/health/route";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import { disconnectRuntimePrismaForTests } from "@/platform/db/prisma";

const ORIGINAL_ENV = { ...process.env };

function restoreEnv(): void {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) {
      delete process.env[key];
    }
  }
  Object.assign(process.env, ORIGINAL_ENV);
  resetServerEnvCacheForTests();
}

describe("GET /api/health", () => {
  beforeEach(async () => {
    await disconnectRuntimePrismaForTests();
    restoreEnv();
    delete process.env.DATABASE_URL;
    delete process.env.DIRECT_DATABASE_URL;
    delete process.env.SHADOW_DATABASE_URL;
    delete process.env.CLINICAL_AI_ENABLED;
    delete process.env.LIVE_MEDICAL_SERVICES_ENABLED;
    delete process.env.LIVE_PAYMENTS_ENABLED;
    resetServerEnvCacheForTests();
  });

  afterEach(async () => {
    await disconnectRuntimePrismaForTests();
    restoreEnv();
  });

  it("distinguishes application liveness from unconfigured database readiness", async () => {
    const req = new NextRequest("http://localhost:3000/api/health", {
      headers: { "x-request-id": "req-health-001" },
    });

    const response = await GET(req);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe("req-health-001");
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");

    expect(body.status).toBe("ok");
    expect(body.liveness).toBe("available");
    expect(body.readiness).toBe("not_ready");
    expect(body.service).toBe("medisphere");
    expect(body.timezone).toBe("Asia/Dhaka");
    expect(body.currency).toBe("BDT");

    expect(body.checks).toEqual({
      application: { status: "available" },
      database: {
        status: "unconfigured",
        configured: false,
        ready: false,
        adapter: "prisma-adapter-pg",
        targetEngine: "postgresql",
      },
    });

    expect(body.safetyControls).toEqual({
      clinicalAiEnabled: false,
      liveMedicalServicesEnabled: false,
      livePaymentsEnabled: false,
      bkashLiveEnabled: false,
      sslcommerzLiveEnabled: false,
    });
  });

  it("reports unavailable without leaking connection credentials when DATABASE_URL points to an unreachable endpoint", async () => {
    const fakeSecretPassword = "never_leak_this_password_9876";
    // Port 1 on localhost refuses connection immediately without touching any real database
    process.env.DATABASE_URL = `postgresql://medisphere_dev_app:${fakeSecretPassword}@127.0.0.1:1/medisphere_dev`;
    process.env.DB_CONNECT_TIMEOUT_MS = "500";
    resetServerEnvCacheForTests();

    const req = new NextRequest("http://localhost:3000/api/health");
    const response = await GET(req);
    const rawText = await response.text();
    const body = JSON.parse(rawText) as {
      liveness: string;
      readiness: string;
      checks: {
        database: { status: string; configured: boolean; ready: boolean };
      };
    };

    expect(response.status).toBe(200);
    expect(body.liveness).toBe("available");
    expect(body.readiness).toBe("not_ready");
    expect(body.checks.database.status).toBe("unavailable");
    expect(body.checks.database.configured).toBe(true);
    expect(body.checks.database.ready).toBe(false);
    expect(rawText).not.toContain(fakeSecretPassword);
    expect(rawText).not.toContain("postgresql://");
  });

  it("returns a sanitized 500 error envelope if environment validation fails", async () => {
    process.env.CLINICAL_AI_ENABLED = "invalid_boolean";
    resetServerEnvCacheForTests();

    const req = new NextRequest("http://localhost:3000/api/health", {
      headers: { "x-request-id": "req-health-err" },
    });
    const response = await GET(req);
    const body = (await response.json()) as {
      error: { code: string; message: string; requestId: string };
    };

    expect(response.status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(body.error.requestId).toBe("req-health-err");
    expect(body.error.message).toBe("An unexpected internal error occurred.");
  });
});
