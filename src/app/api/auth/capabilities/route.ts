import { NextResponse } from "next/server";
import { getServerEnv, isGoogleOAuthConfigured } from "@/platform/config/env";
import { getEmailDeliveryStatus } from "@/platform/email";
import { getSafetyFlagSnapshot } from "@/platform/feature-flags";

export const dynamic = "force-dynamic";

/**
 * Non-sensitive authentication capability flags for client forms.
 * Never exposes provider credentials, secrets, or internal connection strings.
 */
export async function GET(): Promise<NextResponse> {
  const env = getServerEnv();
  const emailStatus = getEmailDeliveryStatus(env);
  const safetyFlags = getSafetyFlagSnapshot(env);

  return NextResponse.json(
    {
      googleOAuthEnabled: isGoogleOAuthConfigured(env),
      emailDeliveryMode: emailStatus.mode,
      emailLiveDeliveryEnabled: emailStatus.liveDeliveryEnabled,
      safetyControls: safetyFlags,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    },
  );
}
