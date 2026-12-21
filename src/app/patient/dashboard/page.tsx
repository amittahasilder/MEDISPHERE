import { PatientDashboardPanel } from "@/components/patient/patient-dashboard-panel";
import { PatientShell } from "@/components/patient/patient-shell";
import { getPatientMessages } from "@/lib/i18n/patient-messages";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function PatientDashboardPage() {
  const { actor, locale } = await requireVerifiedPageActor(
    "/patient/dashboard",
  );
  const messages = getPatientMessages(locale);

  return (
    <PatientShell
      initialLocale={locale}
      actorName={actor.name}
      actorEmail={actor.email}
      breadcrumbs={[{ label: messages.nav.dashboard }]}
    >
      <PatientDashboardPanel />
    </PatientShell>
  );
}
