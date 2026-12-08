import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getServerUiLocale } from "@/lib/i18n/server-locale";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  resolveAuthenticatedActor,
  type VerifiedAuthActor,
} from "@/platform/authz/server";

export async function requireVerifiedPageActor(nextPath: string): Promise<{
  readonly actor: VerifiedAuthActor;
  readonly locale: UiLocale;
  readonly requestId: string;
}> {
  const [reqHeaders, locale] = await Promise.all([
    headers(),
    getServerUiLocale(),
  ]);
  const requestId =
    reqHeaders.get("x-request-id")?.trim() || crypto.randomUUID();

  const actor = await resolveAuthenticatedActor(reqHeaders);
  if (!actor || actor.accountStatus !== "ACTIVE") {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  if (!actor.emailVerified) {
    redirect("/verify-email");
  }

  return { actor, locale, requestId };
}
