import { FamilyInvitationsPanel } from "@/components/patient/family-invitations-panel";
import { PatientShell } from "@/components/patient/patient-shell";
import { getPatientMessages } from "@/lib/i18n/patient-messages";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function PatientFamilyInvitationsPage() {
  const { actor, locale } = await requireVerifiedPageActor(
    "/patient/family/invitations",
  );
  const messages = getPatientMessages(locale);
  const portal = getPatientPortalMessages(locale);

  return (
    <PatientShell
      initialLocale={locale}
      actorName={actor.name}
      actorEmail={actor.email}
      breadcrumbs={[
        { label: messages.nav.dashboard, href: "/patient/dashboard" },
        { label: messages.nav.family, href: "/patient/family" },
        { label: portal.familyInvitations.title },
      ]}
    >
      <FamilyInvitationsPanel />
    </PatientShell>
  );
}
