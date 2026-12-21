import { EmergencyContactsPanel } from "@/components/patient/emergency-contacts-panel";
import { PatientShell } from "@/components/patient/patient-shell";
import { getPatientMessages } from "@/lib/i18n/patient-messages";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function PatientEmergencyContactsPage() {
  const { actor, locale } = await requireVerifiedPageActor(
    "/patient/emergency-contacts",
  );
  const messages = getPatientMessages(locale);

  return (
    <PatientShell
      initialLocale={locale}
      actorName={actor.name}
      actorEmail={actor.email}
      breadcrumbs={[
        { label: messages.nav.dashboard, href: "/patient/dashboard" },
        { label: messages.nav.emergencyContacts },
      ]}
    >
      <EmergencyContactsPanel />
    </PatientShell>
  );
}
