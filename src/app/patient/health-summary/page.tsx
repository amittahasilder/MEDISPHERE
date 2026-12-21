import { HealthSummaryPanel } from "@/components/patient/health-summary-panel";
import { PatientShell } from "@/components/patient/patient-shell";
import { getPatientMessages } from "@/lib/i18n/patient-messages";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function PatientHealthSummaryPage() {
  const { actor, locale } = await requireVerifiedPageActor(
    "/patient/health-summary",
  );
  const messages = getPatientMessages(locale);

  return (
    <PatientShell
      initialLocale={locale}
      actorName={actor.name}
      actorEmail={actor.email}
      breadcrumbs={[
        { label: messages.nav.dashboard, href: "/patient/dashboard" },
        { label: messages.nav.healthSummary },
      ]}
    >
      <HealthSummaryPanel />
    </PatientShell>
  );
}
