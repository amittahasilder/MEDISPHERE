import { headers } from "next/headers";
import { AuthShell } from "@/components/auth/auth-shell";
import {
  PricingCatalogView,
  type PublicCatalogPlan,
} from "@/components/billing/pricing-catalog-view";
import { getServerUiLocale } from "@/lib/i18n/server-locale";
import { getPublicSubscriptionCatalog } from "@/modules/subscriptions";
import { resolveAuthenticatedActor } from "@/platform/authz/server";
import { serializeJsonSafe } from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export default async function EnterprisePricingPage() {
  const [reqHeaders, locale] = await Promise.all([
    headers(),
    getServerUiLocale(),
  ]);
  const [actor, rawPlans] = await Promise.all([
    resolveAuthenticatedActor(reqHeaders).catch(() => null),
    getPublicSubscriptionCatalog({ category: "ENTERPRISE" }).catch(() => []),
  ]);
  const initialPlans = serializeJsonSafe(rawPlans) as PublicCatalogPlan[];

  return (
    <AuthShell
      locale={locale}
      isAuthenticated={Boolean(actor && actor.accountStatus === "ACTIVE")}
      maxWidthClass="max-w-6xl"
    >
      <PricingCatalogView
        locale={locale}
        isAuthenticated={Boolean(actor && actor.accountStatus === "ACTIVE")}
        lockedCategory="ENTERPRISE"
        initialPlans={initialPlans}
      />
    </AuthShell>
  );
}
